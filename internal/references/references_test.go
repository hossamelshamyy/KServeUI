// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package references

import (
	"context"
	"testing"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	dynamicfake "k8s.io/client-go/dynamic/fake"
	metadatafake "k8s.io/client-go/metadata/fake"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

func TestRegistryLoads(t *testing.T) {
	reg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	for _, id := range []string{
		"modelFormats", "servingRuntimes", "serviceAccounts", "secrets", "configMaps",
		"persistentVolumeClaims", "inferenceServices", "inferenceGraphs",
		"llmInferenceServiceConfigs", "gateways", "httpRoutes", "inferencePools", "storageContainers",
	} {
		if _, ok := reg.entries[id]; !ok {
			t.Errorf("registry misses entry %s", id)
		}
	}
	if _, err := reg.Resolve(context.Background(), &auth.UserClients{}, "nope", "default", "", 0); err == nil {
		t.Error("Resolve of an unknown id should fail")
	}
}

func TestStringAtAndObjectListAt(t *testing.T) {
	object := map[string]any{
		"metadata": map[string]any{"name": "demo"},
		"spec": map[string]any{
			"supportedModelFormats": []any{
				map[string]any{"name": "sklearn", "version": "1"},
				map[string]any{"name": "xgboost"},
				"not-an-object",
			},
			"replicas": int64(3),
		},
	}
	if got := stringAt(object, "metadata.name"); got != "demo" {
		t.Errorf("stringAt metadata.name = %q", got)
	}
	if got := stringAt(object, "spec.replicas"); got != "3" {
		t.Errorf("stringAt spec.replicas = %q", got)
	}
	if got := stringAt(object, "spec.missing.value"); got != "" {
		t.Errorf("stringAt missing = %q", got)
	}
	items := objectListAt(object, "spec.supportedModelFormats")
	if len(items) != 2 {
		t.Fatalf("objectListAt returned %d items, want 2", len(items))
	}
}

func TestResolveModelFormats(t *testing.T) {
	scheme := runtime.NewScheme()
	listKinds := map[schema.GroupVersionResource]string{
		{Group: "serving.kserve.io", Version: "v1alpha1", Resource: "servingruntimes"}:        "ServingRuntimeList",
		{Group: "serving.kserve.io", Version: "v1alpha1", Resource: "clusterservingruntimes"}: "ClusterServingRuntimeList",
		{Group: "serving.kserve.io", Version: "v1beta1", Resource: "inferenceservices"}:       "InferenceServiceList",
		{Group: "", Version: "v1", Resource: "serviceaccounts"}:                               "ServiceAccountList",
	}
	client := dynamicfake.NewSimpleDynamicClientWithCustomListKinds(scheme, listKinds,
		&unstructured.Unstructured{Object: map[string]any{
			"apiVersion": "serving.kserve.io/v1alpha1",
			"kind":       "ServingRuntime",
			"metadata":   map[string]any{"name": "local-runtime", "namespace": "default"},
			"spec": map[string]any{"supportedModelFormats": []any{
				map[string]any{"name": "sklearn", "autoSelect": true},
			}},
		}},
		&unstructured.Unstructured{Object: map[string]any{
			"apiVersion": "serving.kserve.io/v1alpha1",
			"kind":       "ClusterServingRuntime",
			"metadata":   map[string]any{"name": "kserve-sklearnserver"},
			"spec": map[string]any{"supportedModelFormats": []any{
				map[string]any{"name": "sklearn"},
				map[string]any{"name": "xgboost", "version": "2"},
			}},
		}},
		&unstructured.Unstructured{Object: map[string]any{
			"apiVersion": "v1",
			"kind":       "ServiceAccount",
			"metadata":   map[string]any{"name": "demo-sa", "namespace": "default"},
		}},
	)

	reg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	uc := &auth.UserClients{Dynamic: client}

	result, err := reg.Resolve(context.Background(), uc, "modelFormats", "default", "", 0)
	if err != nil {
		t.Fatalf("Resolve: %v", err)
	}
	if len(result.Options) != 2 {
		t.Fatalf("options = %+v, want sklearn and xgboost deduplicated", result.Options)
	}
	if result.Options[0].Value != "sklearn" || result.Options[1].Value != "xgboost" {
		t.Errorf("options = %+v", result.Options)
	}
	if result.Options[1].Detail != "2" {
		t.Errorf("xgboost detail = %q, want 2", result.Options[1].Detail)
	}

	sa, err := reg.Resolve(context.Background(), uc, "serviceAccounts", "default", "", 0)
	if err != nil {
		t.Fatalf("Resolve serviceAccounts: %v", err)
	}
	if len(sa.Options) != 1 || sa.Options[0].Value != "demo-sa" {
		t.Errorf("service account options = %+v", sa.Options)
	}
}

func TestResolveSearchAndLimit(t *testing.T) {
	scheme := runtime.NewScheme()
	listKinds := map[schema.GroupVersionResource]string{
		{Group: "serving.kserve.io", Version: "v1alpha1", Resource: "servingruntimes"}:        "ServingRuntimeList",
		{Group: "serving.kserve.io", Version: "v1alpha1", Resource: "clusterservingruntimes"}: "ClusterServingRuntimeList",
	}
	client := dynamicfake.NewSimpleDynamicClientWithCustomListKinds(scheme, listKinds,
		&unstructured.Unstructured{Object: map[string]any{
			"apiVersion": "serving.kserve.io/v1alpha1",
			"kind":       "ClusterServingRuntime",
			"metadata":   map[string]any{"name": "kserve-sklearnserver"},
			"spec": map[string]any{"supportedModelFormats": []any{
				map[string]any{"name": "sklearn", "version": "1"},
				map[string]any{"name": "xgboost", "version": "2"},
				map[string]any{"name": "mlflow", "version": "3"},
			}},
		}},
	)
	reg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	uc := &auth.UserClients{Dynamic: client}
	ctx := context.Background()

	filtered, err := reg.Resolve(ctx, uc, "modelFormats", "default", "XGB", 0)
	if err != nil {
		t.Fatalf("Resolve search: %v", err)
	}
	if len(filtered.Options) != 1 || filtered.Options[0].Value != "xgboost" {
		t.Errorf("search options = %+v, want xgboost", filtered.Options)
	}
	if filtered.Truncated {
		t.Error("search with one match should not be truncated")
	}

	// search also matches the detail (the runtime version).
	byDetail, err := reg.Resolve(ctx, uc, "modelFormats", "default", "3", 0)
	if err != nil {
		t.Fatalf("Resolve detail search: %v", err)
	}
	if len(byDetail.Options) != 1 || byDetail.Options[0].Value != "mlflow" {
		t.Errorf("detail search options = %+v, want mlflow", byDetail.Options)
	}

	limited, err := reg.Resolve(ctx, uc, "modelFormats", "default", "", 2)
	if err != nil {
		t.Fatalf("Resolve limit: %v", err)
	}
	if len(limited.Options) != 2 || !limited.Truncated {
		t.Errorf("limited options = %d truncated=%v, want 2 and true", len(limited.Options), limited.Truncated)
	}

	// A limit above the maximum is clamped.
	clamped, err := reg.Resolve(ctx, uc, "modelFormats", "default", "", MaxLimit+100)
	if err != nil {
		t.Fatalf("Resolve max limit: %v", err)
	}
	if len(clamped.Options) != 3 || clamped.Truncated {
		t.Errorf("clamped options = %d truncated=%v, want 3 and false", len(clamped.Options), clamped.Truncated)
	}
}

func TestResolveUsesMetadataForNameOnlySources(t *testing.T) {
	scheme := runtime.NewScheme()
	if err := metav1.AddMetaToScheme(scheme); err != nil {
		t.Fatalf("add meta to scheme: %v", err)
	}
	secret := func(namespace, name string) *metav1.PartialObjectMetadata {
		return &metav1.PartialObjectMetadata{
			TypeMeta:   metav1.TypeMeta{APIVersion: "v1", Kind: "Secret"},
			ObjectMeta: metav1.ObjectMeta{Name: name, Namespace: namespace},
		}
	}
	metaClient := metadatafake.NewSimpleMetadataClient(scheme,
		secret("default", "zeta-creds"),
		secret("default", "aws-creds"),
		secret("other", "other-creds"),
	)
	// The dynamic client has no secrets. If Resolve read Secrets with the
	// dynamic client, the result would be empty.
	dynamicClient := dynamicfake.NewSimpleDynamicClient(runtime.NewScheme())

	reg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	uc := &auth.UserClients{Dynamic: dynamicClient, Metadata: metaClient}
	ctx := context.Background()

	result, err := reg.Resolve(ctx, uc, "secrets", "default", "", 0)
	if err != nil {
		t.Fatalf("Resolve secrets: %v", err)
	}
	if len(result.Options) != 2 {
		t.Fatalf("options = %+v, want the two secrets in namespace default", result.Options)
	}
	if result.Options[0].Value != "aws-creds" || result.Options[1].Value != "zeta-creds" {
		t.Errorf("options = %+v, want sorted by name", result.Options)
	}

	searched, err := reg.Resolve(ctx, uc, "secrets", "default", "zeta", 0)
	if err != nil {
		t.Fatalf("Resolve searched secrets: %v", err)
	}
	if len(searched.Options) != 1 || searched.Options[0].Value != "zeta-creds" {
		t.Errorf("searched options = %+v", searched.Options)
	}

	limited, err := reg.Resolve(ctx, uc, "secrets", "default", "", 1)
	if err != nil {
		t.Fatalf("Resolve limited secrets: %v", err)
	}
	if len(limited.Options) != 1 || !limited.Truncated {
		t.Errorf("limited = %+v, want one option and truncated", limited)
	}
}
