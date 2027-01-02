// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"testing"

	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

func TestBuildDashboardOverview(t *testing.T) {
	readyISVC := unstructured.Unstructured{Object: map[string]any{
		"metadata": map[string]any{"name": "ready-isvc"},
		"status":   map[string]any{"conditions": []any{map[string]any{"type": "Ready", "status": "True"}}},
	}}
	failedLLM := unstructured.Unstructured{Object: map[string]any{
		"metadata": map[string]any{"name": "failed-llm"},
		"status":   map[string]any{"conditions": []any{map[string]any{"type": "Ready", "status": "False"}}},
	}}
	unknownISVC := unstructured.Unstructured{Object: map[string]any{
		"metadata": map[string]any{"name": "unknown-isvc"},
	}}
	pods := []corev1.Pod{
		{
			ObjectMeta: metav1.ObjectMeta{Name: "ready", Labels: map[string]string{inferenceServiceLabel: "ready-isvc"}},
			Status: corev1.PodStatus{
				Phase:      corev1.PodRunning,
				Conditions: []corev1.PodCondition{{Type: corev1.PodReady, Status: corev1.ConditionTrue}},
			},
		},
		{
			ObjectMeta: metav1.ObjectMeta{Name: "bad", Labels: map[string]string{appPartOfLabel: llmInferenceServiceValue, appNameLabel: "failed-llm"}},
			Status: corev1.PodStatus{
				Phase: corev1.PodPending,
				ContainerStatuses: []corev1.ContainerStatus{
					{Name: "main", RestartCount: 3},
				},
			},
		},
		{
			ObjectMeta: metav1.ObjectMeta{Name: "failed", Labels: map[string]string{inferenceServiceLabel: "unknown-isvc"}},
			Status:     corev1.PodStatus{Phase: corev1.PodFailed},
		},
		{
			ObjectMeta: metav1.ObjectMeta{Name: "unrelated", Labels: map[string]string{"app": "other"}},
			Status:     corev1.PodStatus{Phase: corev1.PodFailed, ContainerStatuses: []corev1.ContainerStatus{{RestartCount: 9}}},
		},
	}
	events := []corev1.Event{
		{Type: "Warning", Reason: "BackOff", InvolvedObject: corev1.ObjectReference{Kind: "Pod", Name: "bad"}},
		{Type: "Warning", Reason: "BackOff", InvolvedObject: corev1.ObjectReference{Kind: "LLMInferenceService", Name: "failed-llm"}},
		{Type: "Normal", Reason: "Scheduled", InvolvedObject: corev1.ObjectReference{Kind: "Pod", Name: "ready"}},
		{Type: "Warning", Reason: "Unrelated", InvolvedObject: corev1.ObjectReference{Kind: "Pod", Name: "unrelated"}},
	}
	quotas := []corev1.ResourceQuota{{
		ObjectMeta: metav1.ObjectMeta{Name: "quota", Namespace: "team-a"},
		Spec: corev1.ResourceQuotaSpec{Hard: corev1.ResourceList{
			corev1.ResourceCPU:    resource.MustParse("4"),
			corev1.ResourceMemory: resource.MustParse("8Gi"),
			corev1.ResourcePods:   resource.MustParse("10"),
		}},
		Status: corev1.ResourceQuotaStatus{Used: corev1.ResourceList{
			corev1.ResourceCPU:    resource.MustParse("3800m"),
			corev1.ResourceMemory: resource.MustParse("2Gi"),
			corev1.ResourcePods:   resource.MustParse("3"),
		}},
	}}
	overview := buildDashboardOverview("team-a", map[string][]unstructured.Unstructured{
		"InferenceService":    {readyISVC, unknownISVC},
		"LLMInferenceService": {failedLLM},
	}, pods, events, quotas, false)

	if len(overview.ResourceHealth) != 2 {
		t.Fatalf("resource health = %+v", overview.ResourceHealth)
	}
	isvc := overview.ResourceHealth[0]
	if isvc.Kind != "InferenceService" || isvc.Total != 2 || isvc.Ready != 1 || isvc.Unknown != 1 {
		t.Errorf("InferenceService health = %+v", isvc)
	}
	llm := overview.ResourceHealth[1]
	if llm.NotReady != 1 {
		t.Errorf("LLMInferenceService health = %+v", llm)
	}
	if overview.Workloads.Total != 3 || overview.Workloads.Ready != 1 || overview.Workloads.Unready != 2 || overview.Workloads.Restarts != 3 {
		t.Errorf("workloads = %+v", overview.Workloads)
	}
	if overview.Events.Total != 3 || overview.Events.Warnings != 2 || overview.Events.Reasons[0].Name != "BackOff" || overview.Events.Reasons[0].Count != 2 {
		t.Errorf("events = %+v", overview.Events)
	}
	if len(overview.RecentEvents) != 3 {
		t.Fatalf("recent events = %+v, want 3 KServe events", overview.RecentEvents)
	}
	for _, event := range overview.RecentEvents {
		if event.Name == "unrelated" || event.Reason == "Unrelated" {
			t.Errorf("unrelated event leaked into dashboard: %+v", event)
		}
	}
	if len(overview.Quotas) != 3 || overview.Quotas[0].Resource != "cpu" || overview.Quotas[0].Percent != 95 {
		t.Errorf("quotas = %+v", overview.Quotas)
	}
	if overview.Cache.Installed {
		t.Error("cache reported installed without the CRD")
	}
	foundQuotaInsight, foundWarningInsight, foundCacheInsight := false, false, false
	for _, item := range overview.Insights {
		switch item.ID {
		case "models-not-ready":
			foundWarningInsight = true
			if item.Severity != "warning" {
				t.Errorf("model insight = %+v", item)
			}
		case "cache-not-installed":
			foundCacheInsight = true
		}
		if item.ID == "quota-team-a-quota-cpu" {
			foundQuotaInsight = true
		}
	}
	if !foundQuotaInsight || !foundWarningInsight || !foundCacheInsight {
		t.Errorf("insights = %+v", overview.Insights)
	}
	if overview.Insights[0].Severity != "warning" {
		t.Errorf("warnings should be sorted first: %+v", overview.Insights)
	}
}

func TestBuildDashboardOverviewHealthyCluster(t *testing.T) {
	ready := unstructured.Unstructured{Object: map[string]any{
		"status": map[string]any{"conditions": []any{map[string]any{"type": "Ready", "status": "True"}}},
	}}
	overview := buildDashboardOverview("", map[string][]unstructured.Unstructured{
		"InferenceService": {ready},
		"LocalModelCache":  {ready},
		"LocalModelNode":   {{Object: map[string]any{"spec": map[string]any{"localModels": []any{map[string]any{"name": "m"}}}}}},
	}, []corev1.Pod{{
		Status: corev1.PodStatus{Phase: corev1.PodRunning, Conditions: []corev1.PodCondition{{Type: corev1.PodReady, Status: corev1.ConditionTrue}}},
	}}, nil, nil, true)
	if !overview.Cache.Installed || overview.Cache.Caches != 1 || overview.Cache.ReadyCaches != 1 || overview.Cache.Nodes != 1 || overview.Cache.NodesWithModels != 1 {
		t.Errorf("cache = %+v", overview.Cache)
	}
	if overview.Insights[0].ID != "models-ready" || overview.Insights[0].Severity != "success" {
		t.Errorf("insights = %+v", overview.Insights)
	}
}
