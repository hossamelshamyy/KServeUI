// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"context"
	"errors"
	"testing"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	dynamicfake "k8s.io/client-go/dynamic/fake"
	k8stesting "k8s.io/client-go/testing"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

func targetObject(kind, name, uid string) *unstructured.Unstructured {
	return &unstructured.Unstructured{Object: map[string]any{
		"apiVersion": "serving.kserve.io/v1alpha2",
		"kind":       kind,
		"metadata": map[string]any{
			"name":      name,
			"namespace": "default",
			"uid":       uid,
		},
	}}
}

func workloadObject(kind, name string, ownerUID string, labels map[string]string) *unstructured.Unstructured {
	meta := map[string]any{
		"name":      name,
		"namespace": "default",
	}
	if ownerUID != "" {
		meta["ownerReferences"] = []any{map[string]any{
			"apiVersion": "serving.kserve.io/v1alpha2",
			"kind":       "LLMInferenceService",
			"name":       "svc",
			"uid":        ownerUID,
			"controller": true,
		}}
	}
	if labels != nil {
		meta["labels"] = func() map[string]any {
			out := map[string]any{}
			for k, v := range labels {
				out[k] = v
			}
			return out
		}()
	}
	return &unstructured.Unstructured{Object: map[string]any{
		"apiVersion": "apps/v1",
		"kind":       kind,
		"metadata":   meta,
	}}
}

func TestIsWorkloadOwnedByTarget(t *testing.T) {
	svc := targetObject("LLMInferenceService", "svc", "uid-1")
	if !isWorkloadOwnedByTarget(svc, workloadObject("Deployment", "owned-by-uid", "uid-1", nil)) {
		t.Error("ownerReference UID should count as owned")
	}
	if !isWorkloadOwnedByTarget(svc, workloadObject("Deployment", "owned-by-label", "", map[string]string{
		"app.kubernetes.io/part-of": "llminferenceservice",
		"app.kubernetes.io/name":    "svc",
	})) {
		t.Error("LLMInferenceService labels should count as owned")
	}
	if isWorkloadOwnedByTarget(svc, workloadObject("Deployment", "unowned", "other", nil)) {
		t.Error("another owner should not count as owned")
	}
	if isWorkloadOwnedByTarget(svc, workloadObject("Deployment", "wrong-name", "", map[string]string{
		"app.kubernetes.io/part-of": "llminferenceservice",
		"app.kubernetes.io/name":    "other",
	})) {
		t.Error("labels for another service should not count as owned")
	}

	isvc := targetObject("InferenceService", "iris", "uid-2")
	if !isWorkloadOwnedByTarget(isvc, workloadObject("Deployment", "predictor", "", map[string]string{
		"serving.kserve.io/inferenceservice": "iris",
	})) {
		t.Error("InferenceService label should count as owned")
	}
	graph := targetObject("InferenceGraph", "graph", "uid-3")
	if !isWorkloadOwnedByTarget(graph, workloadObject("Deployment", "graph", "", map[string]string{
		"serving.kserve.io/inferencegraph": "graph",
	})) {
		t.Error("InferenceGraph label should count as owned")
	}
}

func TestDeleteOwnedWorkloadsReportsWarnings(t *testing.T) {
	scheme := runtime.NewScheme()
	listKinds := map[schema.GroupVersionResource]string{
		{Group: "apps", Version: "v1", Resource: "deployments"}: "DeploymentList",
	}
	owned := workloadObject("Deployment", "owned", "uid-1", nil)
	other := workloadObject("Deployment", "other", "uid-2", nil)
	client := dynamicfake.NewSimpleDynamicClientWithCustomListKinds(scheme, listKinds, owned, other)
	client.PrependReactor("delete", "deployments", func(action k8stesting.Action) (bool, runtime.Object, error) {
		deleteAction, ok := action.(k8stesting.DeleteAction)
		if ok && deleteAction.GetName() == "owned" {
			return true, nil, errors.New("delete failed")
		}
		return false, nil, nil
	})
	target := targetObject("LLMInferenceService", "svc", "uid-1")
	workloads := []workloadTarget{
		{
			ref:  recreateWorkloadRef{Group: "apps", Version: "v1", Resource: "deployments", Name: "owned"},
			gvr:  schema.GroupVersionResource{Group: "apps", Version: "v1", Resource: "deployments"},
			kind: "Deployment",
		},
		{
			ref:  recreateWorkloadRef{Group: "apps", Version: "v1", Resource: "deployments", Name: "other"},
			gvr:  schema.GroupVersionResource{Group: "apps", Version: "v1", Resource: "deployments"},
			kind: "Deployment",
		},
	}
	deleted, warnings := deleteOwnedWorkloads(context.Background(), client, target, "default", workloads)
	if len(deleted) != 0 {
		t.Errorf("deleted = %+v, want none", deleted)
	}
	if len(warnings) != 2 {
		t.Fatalf("warnings = %+v, want one delete failure and one ownership skip", warnings)
	}
	if _, err := client.Resource(workloads[0].gvr).Namespace("default").Get(context.Background(), "owned", metav1.GetOptions{}); err != nil {
		t.Errorf("owned workload should remain after failed delete: %v", err)
	}
}

func TestResolveRecreateWorkloadsRejectsUnexpectedKind(t *testing.T) {
	scheme := runtime.NewScheme()
	client := dynamicfake.NewSimpleDynamicClient(scheme)
	uc := &auth.UserClients{Dynamic: client}
	target := targetObject("LLMInferenceService", "svc", "uid-1")
	_, _, err := resolveRecreateWorkloads(context.Background(), uc, target, "default", []recreateWorkloadRef{{
		Group: "apps", Version: "v1", Resource: "pods", Name: "not-allowed",
	}})
	var reqErr *requestError
	if !errors.As(err, &reqErr) || reqErr.status != 400 {
		t.Fatalf("err = %v, want a 400 requestError", err)
	}
}
