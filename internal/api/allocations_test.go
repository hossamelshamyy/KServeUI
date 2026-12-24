// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"testing"

	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
)

func resources(values map[corev1.ResourceName]string) corev1.ResourceRequirements {
	list := corev1.ResourceList{}
	for name, amount := range values {
		list[name] = resource.MustParse(amount)
	}
	return corev1.ResourceRequirements{Requests: list}
}

func nodeWith(name string, allocatable map[corev1.ResourceName]string) corev1.Node {
	list := corev1.ResourceList{}
	for resourceName, amount := range allocatable {
		list[resourceName] = resource.MustParse(amount)
	}
	return corev1.Node{
		ObjectMeta: metav1.ObjectMeta{Name: name},
		Status:     corev1.NodeStatus{Allocatable: list},
	}
}

func TestBuildAllocations(t *testing.T) {
	nodes := []corev1.Node{
		nodeWith("node-b", map[corev1.ResourceName]string{
			corev1.ResourceCPU: "4", corev1.ResourceMemory: "8Gi", "nvidia.com/gpu": "2",
		}),
		nodeWith("node-a", map[corev1.ResourceName]string{
			corev1.ResourceCPU: "2", corev1.ResourceMemory: "4Gi", "amd.com/gpu": "1",
		}),
	}
	pods := []corev1.Pod{
		// Kubelet rule: for each resource the greater of the app containers'
		// sum and the largest init container request, plus pod overhead.
		{
			ObjectMeta: metav1.ObjectMeta{
				Name: "isvc-pod", Namespace: "team-a",
				Labels: map[string]string{inferenceServiceLabel: "model-a", "component": "predictor"},
			},
			Spec: corev1.PodSpec{
				Containers: []corev1.Container{
					{Name: "kserve-container", Resources: resources(map[corev1.ResourceName]string{
						corev1.ResourceCPU: "500m", corev1.ResourceMemory: "1Gi", "nvidia.com/gpu": "1",
					})},
					{Name: "sidecar", Resources: resources(map[corev1.ResourceName]string{
						corev1.ResourceCPU: "250m", corev1.ResourceMemory: "256Mi",
					})},
				},
				InitContainers: []corev1.Container{
					{Name: "storage-initializer", Resources: resources(map[corev1.ResourceName]string{
						corev1.ResourceCPU: "1", corev1.ResourceMemory: "2Gi",
					})},
				},
				// Overhead is added on top of the max/sum rule.
				Overhead: corev1.ResourceList{
					corev1.ResourceCPU: resource.MustParse("100m"),
				},
			},
			Status: corev1.PodStatus{
				Phase:      corev1.PodRunning,
				Conditions: []corev1.PodCondition{{Type: corev1.PodReady, Status: corev1.ConditionTrue}},
			},
		},
		// Limits only fall back to requests (as the API server defaults them).
		{
			ObjectMeta: metav1.ObjectMeta{
				Name: "llm-pod", Namespace: "team-a",
				Labels: map[string]string{appPartOfLabel: "llminferenceservice", appNameLabel: "llm-a"},
			},
			Spec: corev1.PodSpec{
				Containers: []corev1.Container{{
					Name: "main",
					Resources: corev1.ResourceRequirements{Limits: corev1.ResourceList{
						corev1.ResourceCPU:    resource.MustParse("2"),
						corev1.ResourceMemory: resource.MustParse("4Gi"),
					}},
				}},
			},
			Status: corev1.PodStatus{Phase: corev1.PodRunning},
		},
		// Unlabelled pods count toward the namespace only.
		{
			ObjectMeta: metav1.ObjectMeta{Name: "job-pod", Namespace: "team-b"},
			Spec: corev1.PodSpec{
				Containers: []corev1.Container{{Name: "job", Resources: resources(map[corev1.ResourceName]string{
					corev1.ResourceCPU: "250m", corev1.ResourceMemory: "128Mi", "amd.com/gpu": "1",
				})}},
			},
			Status: corev1.PodStatus{Phase: corev1.PodPending},
		},
		// Finished pods do not count.
		{
			ObjectMeta: metav1.ObjectMeta{
				Name: "done-isvc-pod", Namespace: "team-a",
				Labels: map[string]string{inferenceServiceLabel: "model-a"},
			},
			Spec: corev1.PodSpec{
				Containers: []corev1.Container{{Name: "done", Resources: resources(map[corev1.ResourceName]string{
					corev1.ResourceCPU: "8", corev1.ResourceMemory: "16Gi", "nvidia.com/gpu": "2",
				})}},
			},
			Status: corev1.PodStatus{Phase: corev1.PodSucceeded},
		},
		{
			ObjectMeta: metav1.ObjectMeta{Name: "failed-pod", Namespace: "team-b"},
			Spec: corev1.PodSpec{
				Containers: []corev1.Container{{Name: "failed", Resources: resources(map[corev1.ResourceName]string{
					corev1.ResourceCPU: "4",
				})}},
			},
			Status: corev1.PodStatus{Phase: corev1.PodFailed},
		},
	}
	quotas := []corev1.ResourceQuota{
		{
			ObjectMeta: metav1.ObjectMeta{Name: "team-a-quota", Namespace: "team-a"},
			Spec: corev1.ResourceQuotaSpec{Hard: corev1.ResourceList{
				"requests.cpu":    resource.MustParse("8"),
				"requests.memory": resource.MustParse("16Gi"),
			}},
			Status: corev1.ResourceQuotaStatus{Used: corev1.ResourceList{
				"requests.cpu":    resource.MustParse("3"),
				"requests.memory": resource.MustParse("6Gi"),
			}},
		},
	}

	got := buildAllocations(nodes, pods, quotas)

	// Capacity is summed and nodes are sorted by name.
	if got.Capacity.CPU != 6000 || got.Capacity.Memory != 12<<30 {
		t.Errorf("capacity = %+v", got.Capacity)
	}
	if got.Capacity.Accelerators["nvidia.com/gpu"] != 2 || got.Capacity.Accelerators["amd.com/gpu"] != 1 {
		t.Errorf("capacity accelerators = %+v", got.Capacity.Accelerators)
	}
	if len(got.Capacity.Nodes) != 2 || got.Capacity.Nodes[0].Name != "node-a" || got.Capacity.Nodes[1].Name != "node-b" {
		t.Errorf("capacity nodes = %+v", got.Capacity.Nodes)
	}

	// isvc-pod: CPU max(500+250, 1000) + 100 overhead = 1100m;
	// memory max(1Gi+256Mi, 2Gi) = 2Gi; gpu 1.
	// llm-pod: CPU 2000m, memory 4Gi.
	// job-pod: CPU 250m, memory 128Mi, amd gpu 1.
	wantCPU := int64(1100 + 2000 + 250)
	wantMemory := int64(2<<30) + int64(4<<30) + int64(128<<20)
	if got.Allocated.CPU != wantCPU || got.Allocated.Memory != wantMemory {
		t.Errorf("allocated = %+v, want cpu=%d memory=%d", got.Allocated, wantCPU, wantMemory)
	}
	if got.Allocated.Accelerators["nvidia.com/gpu"] != 1 || got.Allocated.Accelerators["amd.com/gpu"] != 1 {
		t.Errorf("allocated accelerators = %+v", got.Allocated.Accelerators)
	}

	// Namespace totals.
	if len(got.Namespaces) != 2 || got.Namespaces[0].Namespace != "team-a" || got.Namespaces[1].Namespace != "team-b" {
		t.Fatalf("namespaces = %+v", got.Namespaces)
	}
	teamA := got.Namespaces[0].Allocated
	if teamA.CPU != 3100 || teamA.Memory != 6<<30 || teamA.Accelerators["nvidia.com/gpu"] != 1 {
		t.Errorf("team-a allocated = %+v", teamA)
	}
	teamB := got.Namespaces[1].Allocated
	if teamB.CPU != 250 || teamB.Memory != 128<<20 || teamB.Accelerators["amd.com/gpu"] != 1 {
		t.Errorf("team-b allocated = %+v", teamB)
	}

	// Workloads are attributed by KServe's pod labels.
	if len(got.Workloads) != 2 {
		t.Fatalf("workloads = %+v", got.Workloads)
	}
	modelA := got.Workloads[0]
	if modelA.Kind != "InferenceService" || modelA.Namespace != "team-a" || modelA.Name != "model-a" ||
		modelA.Pods != 1 || modelA.ReadyPods != 1 || modelA.Requests.CPU != 1100 ||
		modelA.Requests.Memory != 2<<30 || modelA.Requests.Accelerators["nvidia.com/gpu"] != 1 {
		t.Errorf("model workload = %+v", modelA)
	}
	llmA := got.Workloads[1]
	if llmA.Kind != "LLMInferenceService" || llmA.Name != "llm-a" || llmA.Pods != 1 ||
		llmA.ReadyPods != 0 || llmA.Requests.CPU != 2000 || llmA.Requests.Memory != 4<<30 {
		t.Errorf("llm workload = %+v", llmA)
	}
	if llmA.Requests.Accelerators != nil {
		t.Errorf("llm accelerators = %+v, want nil", llmA.Requests.Accelerators)
	}

	// Quotas keep their hard limits and used amounts as strings.
	if len(got.Quotas) != 1 || got.Quotas[0].Name != "team-a-quota" ||
		got.Quotas[0].Hard["requests.cpu"] != "8" || got.Quotas[0].Used["requests.cpu"] != "3" {
		t.Errorf("quotas = %+v", got.Quotas)
	}
}

func TestBuildAllocationsEmptyCluster(t *testing.T) {
	got := buildAllocations(nil, nil, nil)
	if got.Capacity.CPU != 0 || got.Capacity.Memory != 0 || got.Capacity.Accelerators != nil {
		t.Errorf("empty capacity = %+v", got.Capacity)
	}
	if got.Capacity.Nodes == nil {
		t.Error("nodes should be an empty list, not null")
	}
	if got.Namespaces == nil || got.Workloads == nil || got.Quotas == nil {
		t.Error("collections should be empty lists, not null")
	}
	if got.Allocated.Accelerators != nil {
		t.Errorf("allocated accelerators = %v, want omitted", got.Allocated.Accelerators)
	}
}
