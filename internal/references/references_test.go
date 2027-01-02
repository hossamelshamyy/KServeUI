// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package references

import (
	"context"
	"testing"

	corev1 "k8s.io/api/core/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	dynamicfake "k8s.io/client-go/dynamic/fake"
	k8sfake "k8s.io/client-go/kubernetes/fake"
	metadatafake "k8s.io/client-go/metadata/fake"
	k8stesting "k8s.io/client-go/testing"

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
	if _, err := reg.Resolve(context.Background(), &auth.UserClients{}, "nope", "default", "", 0, nil); err == nil {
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

	result, err := reg.Resolve(context.Background(), uc, "modelFormats", "default", "", 0, nil)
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

	sa, err := reg.Resolve(context.Background(), uc, "serviceAccounts", "default", "", 0, nil)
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

	filtered, err := reg.Resolve(ctx, uc, "modelFormats", "default", "XGB", 0, nil)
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
	byDetail, err := reg.Resolve(ctx, uc, "modelFormats", "default", "3", 0, nil)
	if err != nil {
		t.Fatalf("Resolve detail search: %v", err)
	}
	if len(byDetail.Options) != 1 || byDetail.Options[0].Value != "mlflow" {
		t.Errorf("detail search options = %+v, want mlflow", byDetail.Options)
	}

	limited, err := reg.Resolve(ctx, uc, "modelFormats", "default", "", 2, nil)
	if err != nil {
		t.Fatalf("Resolve limit: %v", err)
	}
	if len(limited.Options) != 2 || !limited.Truncated {
		t.Errorf("limited options = %d truncated=%v, want 2 and true", len(limited.Options), limited.Truncated)
	}

	// A limit above the maximum is clamped.
	clamped, err := reg.Resolve(ctx, uc, "modelFormats", "default", "", MaxLimit+100, nil)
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

	result, err := reg.Resolve(ctx, uc, "secrets", "default", "", 0, nil)
	if err != nil {
		t.Fatalf("Resolve secrets: %v", err)
	}
	if len(result.Options) != 2 {
		t.Fatalf("options = %+v, want the two secrets in namespace default", result.Options)
	}
	if result.Options[0].Value != "aws-creds" || result.Options[1].Value != "zeta-creds" {
		t.Errorf("options = %+v, want sorted by name", result.Options)
	}

	searched, err := reg.Resolve(ctx, uc, "secrets", "default", "zeta", 0, nil)
	if err != nil {
		t.Fatalf("Resolve searched secrets: %v", err)
	}
	if len(searched.Options) != 1 || searched.Options[0].Value != "zeta-creds" {
		t.Errorf("searched options = %+v", searched.Options)
	}

	limited, err := reg.Resolve(ctx, uc, "secrets", "default", "", 1, nil)
	if err != nil {
		t.Fatalf("Resolve limited secrets: %v", err)
	}
	if len(limited.Options) != 1 || !limited.Truncated {
		t.Errorf("limited = %+v, want one option and truncated", limited)
	}
}

func TestResolveDependentReferences(t *testing.T) {
	reg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	ctx := context.Background()

	// Namespaces come from the metadata client.
	scheme := runtime.NewScheme()
	if err := metav1.AddMetaToScheme(scheme); err != nil {
		t.Fatalf("add meta to scheme: %v", err)
	}
	ns := func(name string) *metav1.PartialObjectMetadata {
		return &metav1.PartialObjectMetadata{
			TypeMeta:   metav1.TypeMeta{APIVersion: "v1", Kind: "Namespace"},
			ObjectMeta: metav1.ObjectMeta{Name: name},
		}
	}
	metaClient := metadatafake.NewSimpleMetadataClient(scheme, ns("zeta"), ns("alpha"))
	resolved, err := reg.Resolve(ctx, &auth.UserClients{Metadata: metaClient}, "namespaces", "", "", 0, nil)
	if err != nil {
		t.Fatalf("Resolve namespaces: %v", err)
	}
	if len(resolved.Options) != 2 || resolved.Options[0].Value != "alpha" || resolved.Options[1].Value != "zeta" {
		t.Errorf("namespaces = %+v", resolved.Options)
	}

	// Gateway sections depend on the selected gateway and namespace.
	gatewayObject := &unstructured.Unstructured{Object: map[string]any{
		"apiVersion": "gateway.networking.k8s.io/v1",
		"kind":       "Gateway",
		"metadata":   map[string]any{"name": "main", "namespace": "default"},
		"spec": map[string]any{"listeners": []any{
			map[string]any{"name": "https", "protocol": "HTTPS", "port": int64(443)},
			map[string]any{"name": "http", "protocol": "HTTP", "port": int64(80)},
		}},
	}}
	dyn := dynamicfake.NewSimpleDynamicClient(runtime.NewScheme())
	dyn.PrependReactor("get", "gateways", func(action k8stesting.Action) (bool, runtime.Object, error) {
		get := action.(k8stesting.GetAction)
		if get.GetName() == "main" && get.GetNamespace() == "default" {
			return true, gatewayObject, nil
		}
		return true, nil, apierrors.NewNotFound(schema.GroupResource{Group: "gateway.networking.k8s.io", Resource: "gateways"}, get.GetName())
	})
	uc := &auth.UserClients{Dynamic: dyn}
	sections, err := reg.Resolve(ctx, uc, "gatewaySections", "default", "", 0, map[string]string{
		"gateway": "main", "gatewayNamespace": "default",
	})
	if err != nil {
		t.Fatalf("Resolve gatewaySections: %v", err)
	}
	if len(sections.Options) != 2 || sections.Options[0].Value != "http" || sections.Options[1].Value != "https" {
		t.Fatalf("gateway sections = %+v", sections.Options)
	}
	if sections.Options[1].Detail != "HTTPS :443" {
		t.Errorf("https detail = %q", sections.Options[1].Detail)
	}
	missingParent, err := reg.Resolve(ctx, uc, "gatewaySections", "default", "", 0, nil)
	if err != nil {
		t.Fatalf("Resolve missing parent: %v", err)
	}
	if len(missingParent.Options) != 0 || missingParent.Hint == "" {
		t.Errorf("missing parent result = %+v, want empty options and a hint", missingParent)
	}

	// ConfigMap keys depend on the selected ConfigMap in the namespace.
	typed := k8sfake.NewSimpleClientset(&corev1.ConfigMap{
		ObjectMeta: metav1.ObjectMeta{Name: "epp-config", Namespace: "default"},
		Data:       map[string]string{"plugins.yaml": "a", "b.yaml": "b"},
	})
	keys, err := reg.Resolve(ctx, &auth.UserClients{Typed: typed}, "configMapKeys", "default", "", 0, map[string]string{
		"configMap": "epp-config",
	})
	if err != nil {
		t.Fatalf("Resolve configMapKeys: %v", err)
	}
	if len(keys.Options) != 2 || keys.Options[0].Value != "b.yaml" || keys.Options[1].Value != "plugins.yaml" {
		t.Errorf("config map keys = %+v", keys.Options)
	}
	noConfigMap, err := reg.Resolve(ctx, &auth.UserClients{Typed: typed}, "configMapKeys", "default", "", 0, nil)
	if err != nil {
		t.Fatalf("Resolve missing configMap: %v", err)
	}
	if len(noConfigMap.Options) != 0 || noConfigMap.Hint == "" {
		t.Errorf("missing configmap result = %+v", noConfigMap)
	}
}

func TestResolveLLMInferenceServiceConfigsAcrossNamespaces(t *testing.T) {
	scheme := runtime.NewScheme()
	listKinds := map[schema.GroupVersionResource]string{
		{Group: "serving.kserve.io", Version: "v1alpha2", Resource: "llminferenceserviceconfigs"}: "LLMInferenceServiceConfigList",
	}
	dyn := dynamicfake.NewSimpleDynamicClientWithCustomListKinds(scheme, listKinds,
		&unstructured.Unstructured{Object: map[string]any{
			"apiVersion": "serving.kserve.io/v1alpha2",
			"kind":       "LLMInferenceServiceConfig",
			"metadata":   map[string]any{"name": "team-template", "namespace": "team-a"},
		}},
		&unstructured.Unstructured{Object: map[string]any{
			"apiVersion": "serving.kserve.io/v1alpha2",
			"kind":       "LLMInferenceServiceConfig",
			"metadata":   map[string]any{"name": "shared-template", "namespace": "team-a"},
		}},
		&unstructured.Unstructured{Object: map[string]any{
			"apiVersion": "serving.kserve.io/v1alpha2",
			"kind":       "LLMInferenceServiceConfig",
			"metadata": map[string]any{
				"name": "reusable-epp", "namespace": "team-a",
				"labels": map[string]any{"kserve-ui/reusable-epp": "true"},
			},
		}},
		&unstructured.Unstructured{Object: map[string]any{
			"apiVersion": "serving.kserve.io/v1alpha2",
			"kind":       "LLMInferenceServiceConfig",
			"metadata":   map[string]any{"name": "kserve-config-llm-template", "namespace": "kserve"},
		}},
		&unstructured.Unstructured{Object: map[string]any{
			"apiVersion": "serving.kserve.io/v1alpha2",
			"kind":       "LLMInferenceServiceConfig",
			"metadata":   map[string]any{"name": "shared-template", "namespace": "kserve"},
		}},
	)
	reg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	uc := &auth.UserClients{Dynamic: dyn}
	ctx := context.Background()

	// A service in default sees the system configs from kserve.
	resolved, err := reg.Resolve(ctx, uc, "llmInferenceServiceConfigs", "default", "", 0, map[string]string{"systemNamespace": "kserve"})
	if err != nil {
		t.Fatalf("Resolve default: %v", err)
	}
	defaultByName := map[string]string{}
	for _, option := range resolved.Options {
		defaultByName[option.Value] = option.Detail
	}
	if len(defaultByName) != 2 || defaultByName["kserve-config-llm-template"] != "kserve" || defaultByName["shared-template"] != "kserve" {
		t.Errorf("default options = %+v", resolved.Options)
	}

	// A service in team-a sees its own configs first and system configs too,
	// with a local name taking priority over the same system name.
	resolved, err = reg.Resolve(ctx, uc, "llmInferenceServiceConfigs", "team-a", "", 0, map[string]string{"systemNamespace": "kserve"})
	if err != nil {
		t.Fatalf("Resolve team-a: %v", err)
	}
	byName := map[string]string{}
	for _, option := range resolved.Options {
		byName[option.Value] = option.Detail
	}
	if len(byName) != 4 || byName["team-template"] != "team-a" || byName["shared-template"] != "team-a" || byName["kserve-config-llm-template"] != "kserve" || byName["reusable-epp"] != "team-a · Reusable EPP" {
		t.Errorf("team-a options = %+v", resolved.Options)
	}
}
