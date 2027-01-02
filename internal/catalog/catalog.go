// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// Package catalog combines the generated KServe schemas with the curated
// sidebar catalog. KServe resource kinds and versions come from the generated
// index; catalog.yaml only maps kinds to sections and lists related resources.
package catalog

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"sigs.k8s.io/yaml"

	"github.com/hossamelshamyy/KServeUI/schemas"
)

//go:embed catalog.yaml
var catalogYAML []byte

// VersionInfo describes one served version of a resource.
type VersionInfo struct {
	Version string `json:"version"`
	Served  bool   `json:"served"`
	Storage bool   `json:"storage"`
}

// Resource is one entry in the catalog.
type Resource struct {
	Group       string        `json:"group"`
	Version     string        `json:"version"`
	Kind        string        `json:"kind"`
	Resource    string        `json:"resource"`
	Versions    []VersionInfo `json:"versions,omitempty"`
	Scope       string        `json:"scope,omitempty"`
	ShortNames  []string      `json:"shortNames,omitempty"`
	Section     string        `json:"section"`
	KServe      bool          `json:"kserve"`
	Description string        `json:"description,omitempty"`
}

// Section groups catalog resources for the sidebar.
type Section struct {
	ID        string     `json:"id"`
	Title     string     `json:"title"`
	Resources []Resource `json:"resources"`
}

// Catalog is the full resource catalog returned to the web app.
type Catalog struct {
	KServeVersion string    `json:"kserveVersion"`
	SourceCommit  string    `json:"sourceCommit"`
	Sections      []Section `json:"sections"`
}

type config struct {
	Sections     []sectionConfig   `json:"sections"`
	KServeKinds  map[string]string `json:"kserveKinds"`
	Descriptions map[string]string `json:"descriptions"`
	Related      []Resource        `json:"related"`
}

type sectionConfig struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

// generated index types (subset of schemas/kserve/<version>/index.json).

type generatedIndex struct {
	KServe struct {
		Tag     string `json:"tag"`
		Commit  string `json:"commit"`
		Version string `json:"version"`
	} `json:"kserve"`
	Resources []struct {
		Group      string   `json:"group"`
		Version    string   `json:"version"`
		Kind       string   `json:"kind"`
		Plural     string   `json:"plural"`
		ShortNames []string `json:"shortNames"`
		Scope      string   `json:"scope"`
		Served     bool     `json:"served"`
		Storage    bool     `json:"storage"`
		Schema     string   `json:"schema"`
	} `json:"resources"`
}

// Load builds the catalog from the embedded generated schemas and
// catalog.yaml.
func Load() (*Catalog, error) {
	index, _, err := loadIndex()
	if err != nil {
		return nil, err
	}
	var cfg config
	if err := yaml.Unmarshal(catalogYAML, &cfg); err != nil {
		return nil, fmt.Errorf("parse catalog.yaml: %w", err)
	}

	sections := make([]Section, 0, len(cfg.Sections))
	sectionIndex := make(map[string]int, len(cfg.Sections))
	for _, s := range cfg.Sections {
		sectionIndex[s.ID] = len(sections)
		sections = append(sections, Section{ID: s.ID, Title: s.Title, Resources: []Resource{}})
	}

	// Aggregate the generated KServe resources by group, plural.
	type key struct{ group, plural string }
	aggregated := map[key]*Resource{}
	var order []key
	for _, r := range index.Resources {
		k := key{r.Group, r.Plural}
		entry, ok := aggregated[k]
		if !ok {
			section, mapped := cfg.KServeKinds[r.Kind]
			if !mapped {
				section = "other"
			}
			entry = &Resource{
				Group:       r.Group,
				Kind:        r.Kind,
				Resource:    r.Plural,
				Scope:       r.Scope,
				ShortNames:  r.ShortNames,
				Section:     section,
				KServe:      true,
				Description: cfg.Descriptions[r.Kind],
			}
			aggregated[k] = entry
			order = append(order, k)
		}
		entry.Versions = append(entry.Versions, VersionInfo{Version: r.Version, Served: r.Served, Storage: r.Storage})
		if r.Storage {
			entry.Version = r.Version
		}
	}
	// Keep versions in the order of the KServe source and make sure a primary
	// version exists even if the generator marked none as storage.
	for _, k := range order {
		entry := aggregated[k]
		if entry.Version == "" && len(entry.Versions) > 0 {
			entry.Version = entry.Versions[0].Version
		}
		idx, ok := sectionIndex[entry.Section]
		if !ok {
			return nil, fmt.Errorf("catalog.yaml: unknown section %q for kind %s", entry.Section, entry.Kind)
		}
		sections[idx].Resources = append(sections[idx].Resources, *entry)
	}

	for _, r := range cfg.Related {
		if r.Group == "" || r.Resource == "" || r.Kind == "" {
			return nil, fmt.Errorf("catalog.yaml: related resource %q needs group, resource and kind", r.Kind)
		}
		idx, ok := sectionIndex[r.Section]
		if !ok {
			return nil, fmt.Errorf("catalog.yaml: unknown section %q for %s", r.Section, r.Kind)
		}
		r.KServe = false
		if r.Description == "" {
			r.Description = cfg.Descriptions[r.Kind]
		}
		sections[idx].Resources = append(sections[idx].Resources, r)
	}

	// Drop empty sections but keep the curated order.
	result := make([]Section, 0, len(sections))
	for _, s := range sections {
		if len(s.Resources) > 0 {
			result = append(result, s)
		}
	}

	return &Catalog{
		KServeVersion: index.KServe.Tag,
		SourceCommit:  index.KServe.Commit,
		Sections:      result,
	}, nil
}

// Schema returns the embedded OpenAPI v3 schema for a KServe resource version.
// group "" means the core group, but KServe resources all use
// serving.kserve.io. Lookup is by kind; "core" is accepted for the group path
// segment for symmetry with the resource API.
func Schema(group, version, kind string) ([]byte, bool) {
	index, dir, err := loadIndex()
	if err != nil {
		return nil, false
	}
	if group == "core" {
		group = ""
	}
	for _, r := range index.Resources {
		if r.Group == group && r.Version == version && strings.EqualFold(r.Kind, kind) {
			data, err := schemas.FS.ReadFile("kserve/" + dir + "/" + r.Schema)
			if err != nil {
				return nil, false
			}
			return data, true
		}
	}
	return nil, false
}

// Resources returns a flat list of all catalog resources.
func (c *Catalog) Resources() []Resource {
	var out []Resource
	for _, s := range c.Sections {
		out = append(out, s.Resources...)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Group != out[j].Group {
			return out[i].Group < out[j].Group
		}
		if out[i].Resource != out[j].Resource {
			return out[i].Resource < out[j].Resource
		}
		return out[i].Version < out[j].Version
	})
	return out
}

func loadIndex() (*generatedIndex, string, error) {
	entries, err := schemas.FS.ReadDir("kserve")
	if err != nil {
		return nil, "", fmt.Errorf("read embedded schemas: %w", err)
	}
	if len(entries) == 0 {
		return nil, "", fmt.Errorf("no embedded KServe schemas found; run make gen-crds")
	}
	// Use the generated index of the latest (and normally only) version.
	var dirs []string
	for _, e := range entries {
		if e.IsDir() {
			dirs = append(dirs, e.Name())
		}
	}
	sort.Strings(dirs)
	if len(dirs) == 0 {
		return nil, "", fmt.Errorf("no embedded KServe schema directory found; run make gen-crds")
	}
	dir := dirs[len(dirs)-1]
	data, err := schemas.FS.ReadFile("kserve/" + dir + "/index.json")
	if err != nil {
		return nil, "", fmt.Errorf("read schema index for %s: %w", dir, err)
	}
	var index generatedIndex
	if err := json.Unmarshal(data, &index); err != nil {
		return nil, "", fmt.Errorf("parse schema index for %s: %w", dir, err)
	}
	return &index, dir, nil
}
