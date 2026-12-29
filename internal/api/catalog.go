// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"fmt"
	"net/http"
	"sort"
	"strings"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
	catalogpkg "github.com/hossamelshamyy/KServeUI/internal/catalog"
)

// handleCatalog returns the embedded resource catalog. It needs no token:
// the data is static and ships with the binary.
func (s *Server) handleCatalog(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, s.catalog)
}

// handleSchema returns the generated OpenAPI schema for one KServe resource
// version as JSON.
func (s *Server) handleSchema(w http.ResponseWriter, r *http.Request) {
	group := r.PathValue("group")
	version := r.PathValue("version")
	kind := r.PathValue("kind")
	data, ok := catalogpkg.Schema(group, version, kind)
	if !ok {
		writeError(w, http.StatusNotFound, fmt.Sprintf("no schema for %s/%s %s", group, version, kind))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "public, max-age=300")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

type discoveredResource struct {
	Group      string   `json:"group"`
	Version    string   `json:"version"`
	Resource   string   `json:"resource"`
	Kind       string   `json:"kind"`
	Namespaced bool     `json:"namespaced"`
	Verbs      []string `json:"verbs,omitempty"`
}

// handleDiscovery reports which catalog resources exist in the cluster and
// which version the API server prefers for each. Resources the catalog does
// not mention (for example controller-internal llm-d resources) are left to
// the generic API.
func (s *Server) handleDiscovery(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	discovery := uc.Typed.Discovery()

	preferred := map[string]string{}
	if groups, err := discovery.ServerGroups(); err == nil {
		for _, group := range groups.Groups {
			preferred[group.Name] = group.PreferredVersion.Version
		}
	}

	type catalogKey struct{ group, resource string }
	// Catalog versions win over the group default: for KServe resources the
	// catalog lists the storage version, which is what the UI creates and
	// edits with. Resources outside the catalog are still discovered so the
	// UI can browse any installed CRD.
	catalogPreferred := map[catalogKey]string{}
	for _, res := range s.catalog.Resources() {
		group := res.Group
		if group == "core" {
			group = ""
		}
		key := catalogKey{group, res.Resource}
		if res.Version != "" {
			if _, exists := catalogPreferred[key]; !exists {
				catalogPreferred[key] = res.Version
			}
		}
	}

	_, lists, listErr := discovery.ServerGroupsAndResources()
	if listErr != nil && len(lists) == 0 {
		writeKubeError(w, listErr)
		return
	}

	type candidate struct {
		score int
		res   discoveredResource
	}
	best := map[catalogKey]candidate{}
	for _, list := range lists {
		if list == nil {
			continue
		}
		group, version := splitGroupVersion(list.GroupVersion)
		if version == "" {
			continue
		}
		for _, apiResource := range list.APIResources {
			if strings.Contains(apiResource.Name, "/") {
				continue
			}
			if apiResource.Name == "" || apiResource.Kind == "" {
				continue
			}
			key := catalogKey{group, apiResource.Name}
			score := 0
			if preferred[group] == version {
				score = 1
			}
			if catalogPreferred[key] == version {
				score = 2
			}
			if current, ok := best[key]; ok && current.score >= score {
				continue
			}
			verbs := append([]string(nil), apiResource.Verbs...)
			sort.Strings(verbs)
			displayGroup := group
			if displayGroup == "" {
				displayGroup = "core"
			}
			best[key] = candidate{
				score: score,
				res: discoveredResource{
					Group:      displayGroup,
					Version:    version,
					Resource:   apiResource.Name,
					Kind:       apiResource.Kind,
					Namespaced: apiResource.Namespaced,
					Verbs:      verbs,
				},
			}
		}
	}

	resources := make([]discoveredResource, 0, len(best))
	for _, c := range best {
		resources = append(resources, c.res)
	}
	sort.Slice(resources, func(i, j int) bool {
		if resources[i].Group != resources[j].Group {
			return resources[i].Group < resources[j].Group
		}
		if resources[i].Resource != resources[j].Resource {
			return resources[i].Resource < resources[j].Resource
		}
		return resources[i].Version < resources[j].Version
	})

	writeJSON(w, http.StatusOK, map[string]any{"resources": resources})
}

// splitGroupVersion splits "group/version" or the core "version".
func splitGroupVersion(groupVersion string) (group, version string) {
	parts := strings.Split(groupVersion, "/")
	if len(parts) == 1 {
		return "", parts[0]
	}
	return parts[0], parts[1]
}
