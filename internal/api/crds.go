// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"net/http"
	"sort"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

// crdInfo describes one installed CustomResourceDefinition for generic
// browsing. Versions are ordered with the storage/preferred version first.
type crdInfo struct {
	Group            string   `json:"group"`
	Kind             string   `json:"kind"`
	Plural           string   `json:"plural"`
	Scope            string   `json:"scope"`
	Versions         []string `json:"versions"`
	StorageVersion   string   `json:"storageVersion"`
	PreferredVersion string   `json:"preferredVersion"`
	ShortNames       []string `json:"shortNames,omitempty"`
}

type crdList struct {
	CRDs []crdInfo `json:"crds"`
}

// handleCRDs lists installed CustomResourceDefinitions so the UI can browse
// resources that are not part of the curated KServe catalog. It uses the
// logged-in user's permissions; a forbidden request is returned as a 403.
func (s *Server) handleCRDs(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	gvr := schema.GroupVersionResource{Group: "apiextensions.k8s.io", Version: "v1", Resource: "customresourcedefinitions"}
	list, err := uc.Dynamic.Resource(gvr).List(r.Context(), metav1.ListOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}
	preferred := map[string]string{}
	if groups, err := uc.Typed.Discovery().ServerGroups(); err == nil {
		for _, group := range groups.Groups {
			preferred[group.Name] = group.PreferredVersion.Version
		}
	}
	crds := make([]crdInfo, 0, len(list.Items))
	for i := range list.Items {
		if info, ok := crdInfoFromObject(&list.Items[i], preferred); ok {
			crds = append(crds, info)
		}
	}
	sort.Slice(crds, func(i, j int) bool {
		if crds[i].Group != crds[j].Group {
			return crds[i].Group < crds[j].Group
		}
		return crds[i].Kind < crds[j].Kind
	})
	writeJSON(w, http.StatusOK, crdList{CRDs: crds})
}

func crdInfoFromObject(obj *unstructured.Unstructured, preferred map[string]string) (crdInfo, bool) {
	group, _, _ := unstructured.NestedString(obj.Object, "spec", "group")
	kind, _, _ := unstructured.NestedString(obj.Object, "spec", "names", "kind")
	plural, _, _ := unstructured.NestedString(obj.Object, "spec", "names", "plural")
	scope, _, _ := unstructured.NestedString(obj.Object, "spec", "scope")
	if group == "" || kind == "" || plural == "" {
		return crdInfo{}, false
	}
	shortNames, _, _ := unstructured.NestedStringSlice(obj.Object, "spec", "names", "shortNames")
	if shortNames == nil {
		shortNames = []string{}
	}
	rawVersions, _, _ := unstructured.NestedSlice(obj.Object, "spec", "versions")
	versions := make([]string, 0, len(rawVersions))
	storage := ""
	served := map[string]bool{}
	for _, raw := range rawVersions {
		version, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		name, _ := version["name"].(string)
		if name == "" {
			continue
		}
		versions = append(versions, name)
		if isServed, _ := version["served"].(bool); isServed {
			served[name] = true
		}
		if isStorage, _ := version["storage"].(bool); isStorage {
			storage = name
		}
	}
	if len(versions) == 0 {
		return crdInfo{}, false
	}
	chosen := ""
	if candidate := preferred[group]; candidate != "" && served[candidate] {
		chosen = candidate
	}
	if chosen == "" && storage != "" {
		chosen = storage
	}
	if chosen == "" {
		for _, version := range versions {
			if served[version] {
				chosen = version
				break
			}
		}
	}
	if chosen == "" {
		chosen = versions[0]
	}
	ordered := []string{chosen}
	for _, version := range versions {
		if version != chosen {
			ordered = append(ordered, version)
		}
	}
	return crdInfo{
		Group:            group,
		Kind:             kind,
		Plural:           plural,
		Scope:            scope,
		Versions:         ordered,
		StorageVersion:   storage,
		PreferredVersion: chosen,
		ShortNames:       shortNames,
	}, true
}
