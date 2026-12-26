// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// Package references resolves the options of dynamic reference fields in
// forms. Sources are read from the cluster with the logged-in user's client.
package references

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"sort"
	"strings"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic"
	"sigs.k8s.io/yaml"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

//go:embed registry.yaml
var registryYAML []byte

// ErrUnknown is returned when a reference id is not in the registry.
var ErrUnknown = errors.New("unknown reference")

// Limit defaults and bounds for the number of returned options.
const (
	DefaultLimit = 500
	MaxLimit     = 2000
)

// Source is one resource collection options are read from.
type Source struct {
	Group    string `json:"group"`
	Version  string `json:"version"`
	Resource string `json:"resource"`
	Scope    string `json:"scope"`
}

type entry struct {
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	Sources    []Source `json:"sources"`
	ListPath   string   `json:"listPath"`
	ValuePath  string   `json:"valuePath"`
	LabelPath  string   `json:"labelPath"`
	DetailPath string   `json:"detailPath"`
}

type registryFile struct {
	Entries []entry `json:"entries"`
}

// Registry holds the configured reference entries.
type Registry struct {
	entries map[string]entry
	order   []string
}

// Option is one choice returned for a reference field.
type Option struct {
	Value  string `json:"value"`
	Label  string `json:"label"`
	Detail string `json:"detail,omitempty"`
}

// ForbiddenSource reports a source the user may not list.
type ForbiddenSource struct {
	Group    string `json:"group"`
	Version  string `json:"version"`
	Resource string `json:"resource"`
	Reason   string `json:"reason,omitempty"`
}

// Result is the response of a reference lookup.
type Result struct {
	ID        string            `json:"id"`
	Title     string            `json:"title,omitempty"`
	Options   []Option          `json:"options"`
	Forbidden []ForbiddenSource `json:"forbidden,omitempty"`
	Truncated bool              `json:"truncated,omitempty"`
}

// Load parses the embedded registry.
func Load() (*Registry, error) {
	var file registryFile
	if err := yaml.Unmarshal(registryYAML, &file); err != nil {
		return nil, fmt.Errorf("parse reference registry: %w", err)
	}
	if len(file.Entries) == 0 {
		return nil, errors.New("reference registry is empty")
	}
	reg := &Registry{entries: make(map[string]entry, len(file.Entries))}
	for _, e := range file.Entries {
		if e.ID == "" || e.ValuePath == "" || len(e.Sources) == 0 {
			return nil, fmt.Errorf("reference entry %q needs an id, valuePath and sources", e.ID)
		}
		if e.LabelPath == "" {
			e.LabelPath = e.ValuePath
		}
		if _, exists := reg.entries[e.ID]; exists {
			return nil, fmt.Errorf("duplicate reference id %q", e.ID)
		}
		reg.entries[e.ID] = e
		reg.order = append(reg.order, e.ID)
	}
	return reg, nil
}

// Resolve lists the options for a reference id in a namespace. search filters
// options by a case-insensitive substring of their label, value or detail;
// limit caps the number of returned options (default DefaultLimit). When more
// options match than the limit allows, Result.Truncated is true.
//
// Sources that only need metadata.name are listed with the metadata client,
// so Secrets and ConfigMaps are never read with their payloads. Sources that
// are forbidden to the user are reported in Result.Forbidden; other source
// errors (for example a missing CRD) skip that source.
func (r *Registry) Resolve(ctx context.Context, uc *auth.UserClients, id, namespace, search string, limit int) (*Result, error) {
	e, ok := r.entries[id]
	if !ok {
		return nil, fmt.Errorf("%w: %s", ErrUnknown, id)
	}
	if limit <= 0 {
		limit = DefaultLimit
	}
	if limit > MaxLimit {
		limit = MaxLimit
	}
	needle := strings.ToLower(strings.TrimSpace(search))
	result := &Result{ID: e.ID, Title: e.Title, Options: []Option{}}
	seen := map[string]bool{}

	matches := func(option Option) bool {
		if needle == "" {
			return true
		}
		return strings.Contains(strings.ToLower(option.Label), needle) ||
			strings.Contains(strings.ToLower(option.Value), needle) ||
			strings.Contains(strings.ToLower(option.Detail), needle)
	}

	for _, source := range e.Sources {
		group := source.Group
		if group == "core" {
			group = ""
		}
		gvr := schema.GroupVersionResource{Group: group, Version: source.Version, Resource: source.Resource}
		namespaced := source.Scope == "namespace" && namespace != ""

		// Name-only entries do not need the objects themselves.
		metadataOnly := e.ListPath == "" && e.ValuePath == "metadata.name" && e.LabelPath == "metadata.name" && e.DetailPath == ""
		if metadataOnly && uc.Metadata != nil {
			var (
				list *metav1.PartialObjectMetadataList
				err  error
			)
			if namespaced {
				list, err = uc.Metadata.Resource(gvr).Namespace(namespace).List(ctx, metav1.ListOptions{})
			} else {
				list, err = uc.Metadata.Resource(gvr).List(ctx, metav1.ListOptions{})
			}
			if err != nil {
				if apierrors.IsForbidden(err) {
					result.Forbidden = append(result.Forbidden, forbiddenSource(group, source, err))
				}
				continue
			}
			for i := range list.Items {
				option := Option{Value: list.Items[i].Name, Label: list.Items[i].Name}
				if option.Value == "" || seen[option.Value] || !matches(option) {
					continue
				}
				seen[option.Value] = true
				result.Options = append(result.Options, option)
			}
			continue
		}

		var ri dynamic.ResourceInterface = uc.Dynamic.Resource(gvr)
		if namespaced {
			ri = uc.Dynamic.Resource(gvr).Namespace(namespace)
		}
		list, err := ri.List(ctx, metav1.ListOptions{})
		if err != nil {
			if apierrors.IsForbidden(err) {
				result.Forbidden = append(result.Forbidden, forbiddenSource(group, source, err))
			}
			continue
		}
		for i := range list.Items {
			item := list.Items[i].Object
			items := []map[string]any{item}
			if e.ListPath != "" {
				items = objectListAt(item, e.ListPath)
			}
			for _, it := range items {
				value := stringAt(it, e.ValuePath)
				if value == "" || seen[value] {
					continue
				}
				label := stringAt(it, e.LabelPath)
				if label == "" {
					label = value
				}
				option := Option{Value: value, Label: label}
				if e.DetailPath != "" {
					option.Detail = stringAt(it, e.DetailPath)
				}
				if !matches(option) {
					continue
				}
				seen[value] = true
				result.Options = append(result.Options, option)
			}
		}
	}

	sort.Slice(result.Options, func(i, j int) bool {
		left := strings.ToLower(result.Options[i].Label)
		right := strings.ToLower(result.Options[j].Label)
		if left != right {
			return left < right
		}
		return result.Options[i].Value < result.Options[j].Value
	})
	if len(result.Options) > limit {
		result.Options = result.Options[:limit]
		result.Truncated = true
	}
	return result, nil
}

func forbiddenSource(group string, source Source, err error) ForbiddenSource {
	display := group
	if display == "" {
		display = "core"
	}
	return ForbiddenSource{
		Group:    display,
		Version:  source.Version,
		Resource: source.Resource,
		Reason:   string(apierrors.ReasonForError(err)),
	}
}

// stringAt reads a nested string by dot path.
func stringAt(object map[string]any, path string) string {
	var current any = object
	for _, key := range strings.Split(path, ".") {
		m, ok := current.(map[string]any)
		if !ok {
			return ""
		}
		current, ok = m[key]
		if !ok {
			return ""
		}
	}
	switch value := current.(type) {
	case string:
		return value
	case float64:
		return fmt.Sprintf("%g", value)
	case int64:
		return fmt.Sprintf("%d", value)
	default:
		return ""
	}
}

// objectListAt returns the objects in an array field by dot path.
func objectListAt(object map[string]any, path string) []map[string]any {
	var current any = object
	for _, key := range strings.Split(path, ".") {
		m, ok := current.(map[string]any)
		if !ok {
			return nil
		}
		current, ok = m[key]
		if !ok {
			return nil
		}
	}
	array, ok := current.([]any)
	if !ok {
		return nil
	}
	out := make([]map[string]any, 0, len(array))
	for _, value := range array {
		if m, ok := value.(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}
