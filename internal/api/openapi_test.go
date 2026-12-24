// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"strings"
	"testing"
)

// TestOpenAPISpecCoversEveryAPIRoute checks that every route registered under
// /api/ (and /healthz) appears in api/openapi.yaml with the same method and
// path template, and that the spec documents no route that does not exist.
func TestOpenAPISpecCoversEveryAPIRoute(t *testing.T) {
	spec := loadSpec(t, "../../api/openapi.yaml")

	documented := map[string]bool{}
	for path, item := range spec.Paths {
		for method := range item {
			if !isMethod(method) {
				continue
			}
			documented[strings.ToUpper(method)+" "+path] = true
		}
	}

	server, err := NewServer(Options{
		WebDir:     t.TempDir(),
		BaseConfig: dummyConfig(),
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}

	registered := map[string]bool{}
	for _, route := range server.Routes() {
		registered[route.method+" "+route.path] = true
	}

	for key := range registered {
		if !documented[key] {
			t.Errorf("route %s is registered but missing from api/openapi.yaml", key)
		}
	}
	for key := range documented {
		if !registered[key] {
			t.Errorf("api/openapi.yaml documents %s but no handler is registered", key)
		}
	}
}
