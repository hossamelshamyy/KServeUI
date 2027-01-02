// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"testing"

	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

func testObject(fields map[string]any) *unstructured.Unstructured {
	return &unstructured.Unstructured{Object: fields}
}

func TestBuildOwnedGraphRelationships(t *testing.T) {
	target := testObject(map[string]any{
		"apiVersion": "serving.kserve.io/v1beta1",
		"kind":       "InferenceService",
		"metadata": map[string]any{
			"name": "iris", "namespace": "default", "uid": "target-uid",
		},
		"status": map[string]any{"conditions": []any{map[string]any{"type": "Ready", "status": "True"}}},
	})
	deployment := ownedItem{
		Group: "apps", Version: "v1", Resource: "deployments", Kind: "Deployment", Namespace: "default", Name: "iris-predictor",
		Object: map[string]any{
			"apiVersion": "apps/v1", "kind": "Deployment",
			"metadata": map[string]any{
				"name": "iris-predictor", "namespace": "default",
				"ownerReferences": []any{map[string]any{"kind": "InferenceService", "name": "iris", "uid": "target-uid"}},
			},
			"spec":   map[string]any{"replicas": int64(1), "selector": map[string]any{"matchLabels": map[string]any{"app": "iris"}}},
			"status": map[string]any{"replicas": int64(1), "readyReplicas": int64(1)},
		},
	}
	pod := ownedItem{
		Group: "", Version: "v1", Resource: "pods", Kind: "Pod", Namespace: "default", Name: "iris-pod",
		Object: map[string]any{
			"apiVersion": "v1", "kind": "Pod",
			"metadata": map[string]any{"name": "iris-pod", "namespace": "default", "labels": map[string]any{"app": "iris"}},
			"spec":     map[string]any{"containers": []any{map[string]any{"name": "kserve-container", "image": "example/iris:1"}}},
			"status": map[string]any{
				"phase":             "Running",
				"conditions":        []any{map[string]any{"type": "Ready", "status": "True"}},
				"containerStatuses": []any{map[string]any{"name": "kserve-container", "ready": true, "restartCount": int64(2)}},
			},
		},
	}
	service := ownedItem{
		Group: "", Version: "v1", Resource: "services", Kind: "Service", Namespace: "default", Name: "iris",
		Object: map[string]any{
			"apiVersion": "v1", "kind": "Service",
			"metadata": map[string]any{"name": "iris", "namespace": "default"},
			"spec":     map[string]any{"selector": map[string]any{"app": "iris"}},
		},
	}
	hpa := ownedItem{
		Group: "autoscaling", Version: "v2", Resource: "horizontalpodautoscalers", Kind: "HorizontalPodAutoscaler", Namespace: "default", Name: "iris-hpa",
		Object: map[string]any{
			"apiVersion": "autoscaling/v2", "kind": "HorizontalPodAutoscaler",
			"metadata": map[string]any{"name": "iris-hpa", "namespace": "default"},
			"spec":     map[string]any{"scaleTargetRef": map[string]any{"kind": "Deployment", "name": "iris-predictor"}},
		},
	}
	route := ownedItem{
		Group: "gateway.networking.k8s.io", Version: "v1", Resource: "httproutes", Kind: "HTTPRoute", Namespace: "default", Name: "iris-route",
		Object: map[string]any{
			"apiVersion": "gateway.networking.k8s.io/v1", "kind": "HTTPRoute",
			"metadata": map[string]any{"name": "iris-route", "namespace": "default"},
			"spec":     map[string]any{"parentRefs": []any{map[string]any{"name": "gateway", "namespace": "default"}}},
		},
	}
	gateway := ownedItem{
		Group: "gateway.networking.k8s.io", Version: "v1", Resource: "gateways", Kind: "Gateway", Namespace: "default", Name: "gateway",
		Object: map[string]any{
			"apiVersion": "gateway.networking.k8s.io/v1", "kind": "Gateway",
			"metadata": map[string]any{"name": "gateway", "namespace": "default"},
			"status":   map[string]any{"conditions": []any{map[string]any{"type": "Programmed", "status": "True"}}},
		},
	}
	graph := buildOwnedGraph(target, []ownedItem{deployment, pod, service, hpa, route, gateway})

	if graph.Target.Name != "iris" || graph.Target.Layer != "target" || graph.Target.State != "ready" {
		t.Fatalf("target = %+v", graph.Target)
	}
	byKey := map[string]graphNode{}
	for _, node := range graph.Nodes {
		byKey[node.Kind+"/"+node.Name] = node
	}
	if node := byKey["Pod/iris-pod"]; node.State != "ready" || len(node.Containers) != 1 || node.Containers[0].Image != "example/iris:1" {
		t.Errorf("pod node = %+v", node)
	}
	if node := byKey["Deployment/iris-predictor"]; node.State != "ready" || node.Layer != "workload" {
		t.Errorf("deployment node = %+v", node)
	}
	if node := byKey["Gateway/gateway"]; node.Layer != "gateway" || node.Tier != 2 || node.State != "ready" {
		t.Errorf("gateway node = %+v", node)
	}
	if node := byKey["Deployment/iris-predictor"]; node.Tier != 3 {
		t.Errorf("deployment tier = %d, want 3", node.Tier)
	}
	if node := byKey["Pod/iris-pod"]; node.Tier != 4 {
		t.Errorf("pod tier = %d, want 4", node.Tier)
	}

	hasEdge := func(fromKind, fromName, toKind, toName, edgeType string) bool {
		from := ""
		to := ""
		if fromKind == "InferenceService" && fromName == "iris" {
			from = graph.Target.ID
		} else if n, ok := byKey[fromKind+"/"+fromName]; ok {
			from = n.ID
		}
		if n, ok := byKey[toKind+"/"+toName]; ok {
			to = n.ID
		}
		for _, edge := range graph.Edges {
			if edge.From == from && edge.To == to && edge.Type == edgeType {
				return true
			}
		}
		return false
	}
	checks := []struct {
		fromKind, fromName, toKind, toName, edgeType string
	}{
		{"InferenceService", "iris", "Deployment", "iris-predictor", "owner"},
		{"Deployment", "iris-predictor", "Pod", "iris-pod", "selector"},
		{"Service", "iris", "Pod", "iris-pod", "service"},
		{"HorizontalPodAutoscaler", "iris-hpa", "Deployment", "iris-predictor", "scale"},
		{"Gateway", "gateway", "HTTPRoute", "iris-route", "route"},
		{"InferenceService", "iris", "Gateway", "gateway", "owner"},
	}
	for _, check := range checks {
		if !hasEdge(check.fromKind, check.fromName, check.toKind, check.toName, check.edgeType) {
			t.Errorf("missing edge %s/%s -> %s/%s (%s); edges = %+v", check.fromKind, check.fromName, check.toKind, check.toName, check.edgeType, graph.Edges)
		}
	}
}

func TestBuildOwnedGraphUnknownStateAndNoItems(t *testing.T) {
	target := testObject(map[string]any{
		"apiVersion": "serving.kserve.io/v1alpha2",
		"kind":       "LLMInferenceService",
		"metadata":   map[string]any{"name": "llm", "namespace": "default"},
	})
	graph := buildOwnedGraph(target, nil)
	if len(graph.Nodes) != 0 || len(graph.Edges) != 0 || graph.Target.State != "unknown" {
		t.Fatalf("graph = %+v", graph)
	}
}

func TestBuildOwnedGraphRoutePoolServiceAndEndpoints(t *testing.T) {
	target := testObject(map[string]any{
		"apiVersion": "serving.kserve.io/v1alpha2",
		"kind":       "LLMInferenceService",
		"metadata":   map[string]any{"name": "llm", "namespace": "default"},
	})
	route := ownedItem{
		Group: "gateway.networking.k8s.io", Version: "v1", Resource: "httproutes", Kind: "HTTPRoute", Namespace: "default", Name: "llm-route",
		Object: map[string]any{
			"apiVersion": "gateway.networking.k8s.io/v1", "kind": "HTTPRoute",
			"metadata": map[string]any{"name": "llm-route", "namespace": "default"},
			"spec": map[string]any{
				"parentRefs": []any{map[string]any{"name": "gateway"}},
				"rules":      []any{map[string]any{"backendRefs": []any{map[string]any{"kind": "InferencePool", "name": "pool"}}}},
			},
		},
	}
	pool := ownedItem{
		Group: "inference.networking.k8s.io", Version: "v1", Resource: "inferencepools", Kind: "InferencePool", Namespace: "default", Name: "pool",
		Object: map[string]any{
			"apiVersion": "inference.networking.k8s.io/v1", "kind": "InferencePool",
			"metadata": map[string]any{"name": "pool", "namespace": "default"},
			"spec": map[string]any{
				"endpointPickerRef": map[string]any{"kind": "Service", "name": "epp"},
				"selector":          map[string]any{"matchLabels": map[string]any{"app": "llm"}},
			},
		},
	}
	eppService := ownedItem{
		Group: "", Version: "v1", Resource: "services", Kind: "Service", Namespace: "default", Name: "epp",
		Object: map[string]any{
			"apiVersion": "v1", "kind": "Service",
			"metadata": map[string]any{"name": "epp", "namespace": "default"},
			"spec":     map[string]any{"selector": map[string]any{"app": "epp"}},
		},
	}
	gateway := ownedItem{
		Group: "gateway.networking.k8s.io", Version: "v1", Resource: "gateways", Kind: "Gateway", Namespace: "default", Name: "gateway",
		Object: map[string]any{
			"apiVersion": "gateway.networking.k8s.io/v1", "kind": "Gateway",
			"metadata": map[string]any{"name": "gateway", "namespace": "default"},
		},
	}
	pod := ownedItem{
		Group: "", Version: "v1", Resource: "pods", Kind: "Pod", Namespace: "default", Name: "llm-pod",
		Object: map[string]any{
			"apiVersion": "v1", "kind": "Pod",
			"metadata": map[string]any{"name": "llm-pod", "namespace": "default", "labels": map[string]any{"app": "llm"}},
			"spec":     map[string]any{"containers": []any{map[string]any{"name": "main", "image": "vllm"}}},
			"status":   map[string]any{"phase": "Running"},
		},
	}
	graph := buildOwnedGraph(target, []ownedItem{route, pool, eppService, gateway, pod})
	byKey := map[string]graphNode{}
	for _, node := range graph.Nodes {
		byKey[node.Kind+"/"+node.Name] = node
	}
	if byKey["InferencePool/pool"].Tier != 1 || byKey["HTTPRoute/llm-route"].Tier != 2 || byKey["Service/epp"].Tier != 3 || byKey["Pod/llm-pod"].Tier != 4 {
		t.Errorf("unexpected tiers: pool=%d route=%d service=%d pod=%d",
			byKey["InferencePool/pool"].Tier, byKey["HTTPRoute/llm-route"].Tier, byKey["Service/epp"].Tier, byKey["Pod/llm-pod"].Tier)
	}
	hasEdge := func(fromKind, fromName, toKind, toName, edgeType string) bool {
		from := byKey[fromKind+"/"+fromName].ID
		to := byKey[toKind+"/"+toName].ID
		for _, edge := range graph.Edges {
			if edge.From == from && edge.To == to && edge.Type == edgeType {
				return true
			}
		}
		return false
	}
	for _, check := range []struct{ fromKind, fromName, toKind, toName, edgeType string }{
		{"HTTPRoute", "llm-route", "InferencePool", "pool", "backend"},
		{"InferencePool", "pool", "Service", "epp", "reference"},
		{"InferencePool", "pool", "Pod", "llm-pod", "pool"},
		{"Gateway", "gateway", "HTTPRoute", "llm-route", "route"},
	} {
		if !hasEdge(check.fromKind, check.fromName, check.toKind, check.toName, check.edgeType) {
			t.Errorf("missing edge %s/%s -> %s/%s (%s)", check.fromKind, check.fromName, check.toKind, check.toName, check.edgeType)
		}
	}
}
