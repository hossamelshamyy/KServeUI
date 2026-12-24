// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"os"
	"strings"
	"testing"

	"k8s.io/client-go/rest"
	"sigs.k8s.io/yaml"
)

type openAPISpec struct {
	Paths map[string]map[string]any `json:"paths"`
}

func loadSpec(t *testing.T, path string) openAPISpec {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read OpenAPI spec: %v", err)
	}
	var spec openAPISpec
	if err := yaml.Unmarshal(data, &spec); err != nil {
		t.Fatalf("parse OpenAPI spec: %v", err)
	}
	if len(spec.Paths) == 0 {
		t.Fatal("OpenAPI spec has no paths")
	}
	return spec
}

func isMethod(name string) bool {
	switch strings.ToLower(name) {
	case "get", "post", "put", "patch", "delete", "head", "options":
		return true
	default:
		return false
	}
}

func dummyConfig() *rest.Config {
	return &rest.Config{Host: "http://127.0.0.1:1"}
}
