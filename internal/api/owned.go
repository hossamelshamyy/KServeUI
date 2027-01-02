// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strings"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

// ownedCandidate is a resource kind that KServe may create for a service.
type ownedCandidate struct {
	group    string
	version  string
	resource string
}

var ownedCandidates = []ownedCandidate{
	{"apps", "v1", "deployments"},
	{"core", "v1", "services"},
	{"core", "v1", "pods"},
	{"networking.k8s.io", "v1", "ingresses"},
	{"autoscaling", "v2", "horizontalpodautoscalers"},
	{"keda.sh", "v1alpha1", "scaledobjects"},
	{"serving.knative.dev", "v1", "services"},
	{"serving.knative.dev", "v1", "configurations"},
	{"serving.knative.dev", "v1", "revisions"},
	{"serving.knative.dev", "v1", "routes"},
	{"gateway.networking.k8s.io", "v1", "httproutes"},
	{"networking.istio.io", "v1", "virtualservices"},
	{"leaderworkerset.x-k8s.io", "v1", "leaderworkersets"},
}

type ownedItem struct {
	Group     string         `json:"group"`
	Version   string         `json:"version"`
	Resource  string         `json:"resource"`
	Kind      string         `json:"kind"`
	Namespace string         `json:"namespace"`
	Name      string         `json:"name"`
	Object    map[string]any `json:"object"`
}

// handleOwned lists the resources KServe created for one namespaced object.
//
// InferenceService and InferenceGraph resources are found by the labels
// KServe puts on everything it creates for them. Other kinds (for example
// LLMInferenceService) are matched through owner references, plus the pods
// selected by the Deployments and LeaderWorkerSets found that way. Listing a
// kind that does not exist in the cluster, or that the user may not list, is
// skipped so partial results still come back.
func (s *Server) handleOwned(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	group := r.PathValue("group")
	if group == "core" {
		group = ""
	}
	version := r.PathValue("version")
	resource := r.PathValue("resource")
	ns := pathNamespace(r)
	name := r.PathValue("name")
	if ns == "" {
		writeError(w, http.StatusBadRequest, "owned resources are only available for namespaced resources (namespace path segment must not be '-')")
		return
	}
	_, items, err := s.collectOwned(r.Context(), uc, group, version, resource, ns, name)
	if err != nil {
		writeKubeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items":     items,
		"namespace": ns,
	})
}

// collectOwned returns the target and the resources KServe created for it.
func (s *Server) collectOwned(ctx context.Context, uc *auth.UserClients, group, version, resource, ns, name string) (*unstructured.Unstructured, []ownedItem, error) {
	target, err := uc.Dynamic.Resource(schema.GroupVersionResource{Group: group, Version: version, Resource: resource}).Namespace(ns).Get(ctx, name, metav1.GetOptions{})
	if err != nil {
		return nil, nil, err
	}

	uid := string(target.GetUID())
	selector := ""
	switch target.GetKind() {
	case "InferenceService":
		selector = "serving.kserve.io/inferenceservice=" + name
	case "InferenceGraph":
		selector = "serving.kserve.io/inferencegraph=" + name
	}

	items := make([]ownedItem, 0)
	seen := map[string]bool{}
	add := func(c ownedCandidate, obj *unstructured.Unstructured) {
		gvrKey := c.group + "/" + c.version + "/" + c.resource
		key := gvrKey + "/" + obj.GetNamespace() + "/" + obj.GetName()
		if seen[key] {
			return
		}
		seen[key] = true
		items = append(items, ownedItem{
			Group:     c.group,
			Version:   c.version,
			Resource:  c.resource,
			Kind:      obj.GetKind(),
			Namespace: obj.GetNamespace(),
			Name:      obj.GetName(),
			Object:    obj.Object,
		})
	}

	podSelectors := make([]string, 0)
	for _, c := range ownedCandidates {
		if c.group == group && c.version == version && c.resource == resource {
			continue
		}
		gvr := schema.GroupVersionResource{Group: c.group, Version: c.version, Resource: c.resource}
		listOptions := metav1.ListOptions{}
		if selector != "" {
			listOptions.LabelSelector = selector
		}
		list, err := uc.Dynamic.Resource(gvr).Namespace(ns).List(ctx, listOptions)
		if err != nil {
			// Missing CRD, forbidden or unavailable API: skip this kind.
			_ = apierrors.IsNotFound(err)
			continue
		}
		for i := range list.Items {
			obj := &list.Items[i]
			owned := selector != ""
			if !owned {
				for _, ref := range obj.GetOwnerReferences() {
					if string(ref.UID) == uid {
						owned = true
						break
					}
				}
			}
			if !owned {
				// Some workloads are linked only through labels that carry the
				// target's name, for example app.kubernetes.io/instance.
				for key, value := range obj.GetLabels() {
					if value == name && (strings.Contains(key, "kserve") || strings.Contains(key, "instance")) {
						owned = true
						break
					}
				}
			}
			if !owned {
				continue
			}
			add(c, obj)
			if c.resource == "deployments" || c.resource == "leaderworkersets" {
				if labelSelector := matchLabelsSelector(obj); labelSelector != "" {
					podSelectors = append(podSelectors, labelSelector)
				}
			}
		}
	}

	// Pods created by collected workloads (for example LLMInferenceService
	// Deployments and LeaderWorkerSets) do not carry the KServe label.
	if len(podSelectors) > 0 {
		podCandidate := ownedCandidate{"core", "v1", "pods"}
		podGVR := schema.GroupVersionResource{Group: "", Version: "v1", Resource: "pods"}
		for _, podSelector := range podSelectors {
			pods, err := uc.Dynamic.Resource(podGVR).Namespace(ns).List(ctx, metav1.ListOptions{LabelSelector: podSelector})
			if err != nil {
				continue
			}
			for i := range pods.Items {
				add(podCandidate, &pods.Items[i])
			}
		}
	}

	sort.SliceStable(items, func(i, j int) bool {
		if items[i].Kind != items[j].Kind {
			return items[i].Kind < items[j].Kind
		}
		return items[i].Name < items[j].Name
	})
	return target, items, nil
}

// matchLabelsSelector turns a workload's spec.selector.matchLabels into a
// label selector string. It returns "" when the workload has no matchLabels.
func matchLabelsSelector(obj *unstructured.Unstructured) string {
	labels, found, err := unstructured.NestedStringMap(obj.Object, "spec", "selector", "matchLabels")
	if err != nil || !found || len(labels) == 0 {
		return ""
	}
	keys := make([]string, 0, len(labels))
	for k := range labels {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf("%s=%s", k, labels[k]))
	}
	return strings.Join(parts, ",")
}
