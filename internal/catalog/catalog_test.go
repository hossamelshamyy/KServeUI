// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package catalog

import (
	"encoding/json"
	"testing"
)

func TestLoad(t *testing.T) {
	cat, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cat.KServeVersion != "v0.21.0" {
		t.Fatalf("KServeVersion = %q, want v0.21.0", cat.KServeVersion)
	}
	if len(cat.SourceCommit) != 40 {
		t.Fatalf("SourceCommit = %q, want a full commit hash", cat.SourceCommit)
	}

	kserveKinds := map[string]Resource{}
	total := 0
	for _, section := range cat.Sections {
		if len(section.Resources) == 0 {
			t.Errorf("section %q is empty", section.ID)
		}
		for _, r := range section.Resources {
			total++
			if r.KServe {
				kserveKinds[r.Kind] = r
			}
			if r.Group == "" || r.Resource == "" || r.Kind == "" || r.Version == "" || r.Section == "" {
				t.Errorf("incomplete resource entry: %+v", r)
			}
		}
	}

	wantKinds := []string{
		"InferenceService", "TrainedModel", "InferenceGraph", "ServingRuntime", "ClusterServingRuntime",
		"ClusterStorageContainer", "LLMInferenceService", "LLMInferenceServiceConfig",
		"LocalModelCache", "LocalModelNamespaceCache", "LocalModelNodeGroup", "LocalModelNode",
		"KernelCache", "KernelCacheCapture", "KernelCacheNodeGroup", "KernelCacheNode",
	}
	if len(kserveKinds) != len(wantKinds) {
		t.Fatalf("KServe kinds in catalog = %d, want %d", len(kserveKinds), len(wantKinds))
	}
	for _, kind := range wantKinds {
		entry, ok := kserveKinds[kind]
		if !ok {
			t.Errorf("missing KServe kind %s", kind)
			continue
		}
		if entry.Description == "" {
			t.Errorf("KServe kind %s has no description", kind)
		}
	}

	isvc := kserveKinds["InferenceService"]
	if isvc.Section != "model-serving" || isvc.Version != "v1beta1" || isvc.Group != "serving.kserve.io" || isvc.Scope != "Namespaced" {
		t.Errorf("InferenceService entry = %+v", isvc)
	}
	if len(isvc.ShortNames) == 0 || isvc.ShortNames[0] != "isvc" {
		t.Errorf("InferenceService shortNames = %v", isvc.ShortNames)
	}

	llmisvc := kserveKinds["LLMInferenceService"]
	if llmisvc.Version != "v1alpha2" {
		t.Errorf("LLMInferenceService primary version = %q, want v1alpha2 (storage)", llmisvc.Version)
	}
	if len(llmisvc.Versions) != 2 || llmisvc.Versions[0].Version != "v1alpha1" || llmisvc.Versions[1].Version != "v1alpha2" {
		t.Errorf("LLMInferenceService versions = %+v", llmisvc.Versions)
	}

	// Related resources are present and not marked as KServe kinds.
	related := map[string]bool{}
	for _, section := range cat.Sections {
		for _, r := range section.Resources {
			if !r.KServe {
				related[r.Group+"/"+r.Resource] = true
			}
		}
	}
	for _, want := range []string{
		"gateway.networking.k8s.io/gateways",
		"gateway.networking.k8s.io/httproutes",
		"keda.sh/scaledobjects",
		"autoscaling/horizontalpodautoscalers",
		"apps/deployments",
		"leaderworkerset.x-k8s.io/leaderworkersets",
		"core/nodes",
	} {
		if !related[want] {
			t.Errorf("missing related resource %s", want)
		}
	}
	if total < 16+len(related) {
		t.Errorf("total catalog entries = %d", total)
	}
}

func TestSchemaLookup(t *testing.T) {
	cat, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	for _, section := range cat.Sections {
		for _, r := range section.Resources {
			if !r.KServe {
				continue
			}
			for _, v := range r.Versions {
				data, ok := Schema(r.Group, v.Version, r.Kind)
				if !ok {
					t.Errorf("schema not found for %s/%s %s", r.Group, v.Version, r.Kind)
					continue
				}
				var doc map[string]any
				if err := json.Unmarshal(data, &doc); err != nil {
					t.Errorf("schema for %s %s is not JSON: %v", r.Kind, v.Version, err)
					continue
				}
				for _, field := range []string{"group", "version", "kind", "scope", "served", "storage", "openAPIV3Schema", "sourceManifest"} {
					if _, ok := doc[field]; !ok {
						t.Errorf("schema for %s %s misses %q", r.Kind, v.Version, field)
					}
				}
				schema, ok := doc["openAPIV3Schema"].(map[string]any)
				if !ok || schema["type"] != "object" {
					t.Errorf("schema for %s %s has no object openAPIV3Schema", r.Kind, v.Version)
				}
			}
		}
	}
	if _, ok := Schema("serving.kserve.io", "v1beta1", "does-not-exist"); ok {
		t.Error("Schema returned true for an unknown kind")
	}
	if _, ok := Schema("serving.kserve.io", "v9", "InferenceService"); ok {
		t.Error("Schema returned true for an unknown version")
	}
}
