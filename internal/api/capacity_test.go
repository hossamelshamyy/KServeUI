// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"testing"

	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
)

func gpuResource(name corev1.ResourceName, amount string) corev1.ResourceList {
	return corev1.ResourceList{name: resource.MustParse(amount)}
}

func TestBuildCapacity(t *testing.T) {
	nodes := []corev1.Node{
		{
			ObjectMeta: metav1.ObjectMeta{
				Name:   "gpu-node-1",
				Labels: map[string]string{"nvidia.com/gpu.product": "NVIDIA-A100", "nvidia.com/gpu.memory": "81920"},
			},
			Spec: corev1.NodeSpec{
				Taints: []corev1.Taint{{Key: "nvidia.com/gpu", Value: "present", Effect: corev1.TaintEffectNoSchedule}},
			},
			Status: corev1.NodeStatus{
				Allocatable: corev1.ResourceList{
					corev1.ResourceCPU: resource.MustParse("8"),
					"nvidia.com/gpu":   resource.MustParse("2"),
					"amd.com/gpu":      resource.MustParse("1"),
				},
			},
		},
		{
			ObjectMeta: metav1.ObjectMeta{Name: "cpu-node"},
			Status: corev1.NodeStatus{
				Allocatable: corev1.ResourceList{corev1.ResourceCPU: resource.MustParse("4")},
			},
		},
	}
	pods := []corev1.Pod{
		{Spec: corev1.PodSpec{NodeName: "gpu-node-1", Containers: []corev1.Container{{Resources: corev1.ResourceRequirements{Requests: gpuResource("nvidia.com/gpu", "1")}}}}},
		// Limits only: extended resources fall back to limits.
		{Spec: corev1.PodSpec{NodeName: "gpu-node-1", Containers: []corev1.Container{{Resources: corev1.ResourceRequirements{Limits: gpuResource("amd.com/gpu", "1")}}}}},
		// Not scheduled and finished pods do not count.
		{Spec: corev1.PodSpec{Containers: []corev1.Container{{Resources: corev1.ResourceRequirements{Requests: gpuResource("nvidia.com/gpu", "2")}}}}},
		{Spec: corev1.PodSpec{NodeName: "gpu-node-1", Containers: []corev1.Container{{Resources: corev1.ResourceRequirements{Requests: gpuResource("nvidia.com/gpu", "2")}}}}, Status: corev1.PodStatus{Phase: corev1.PodSucceeded}},
	}

	resources := buildCapacity(nodes, pods)
	if len(resources) != 2 {
		t.Fatalf("got %d resources (%+v), want 2 (amd.com/gpu and nvidia.com/gpu)", len(resources), resources)
	}

	amd := resources[0]
	if amd.Resource != "amd.com/gpu" || amd.Allocatable != 1 || amd.Allocated != 1 || amd.Free != 0 {
		t.Errorf("amd.com/gpu = %+v", amd)
	}

	nvidia := resources[1]
	if nvidia.Resource != "nvidia.com/gpu" || nvidia.Allocatable != 2 || nvidia.Allocated != 1 || nvidia.Free != 1 {
		t.Errorf("nvidia.com/gpu = %+v", nvidia)
	}
	if len(nvidia.Nodes) != 1 || nvidia.Nodes[0].Name != "gpu-node-1" || nvidia.Nodes[0].Product != "NVIDIA-A100" || nvidia.Nodes[0].Memory != "81920" {
		t.Errorf("nvidia nodes = %+v", nvidia.Nodes)
	}
	if nvidia.Nodes[0].NodeSelector["nvidia.com/gpu.product"] != "NVIDIA-A100" {
		t.Errorf("node selector = %v", nvidia.Nodes[0].NodeSelector)
	}
	if len(nvidia.Products) != 1 || nvidia.Products[0] != "NVIDIA-A100" {
		t.Errorf("products = %v", nvidia.Products)
	}
	if len(nvidia.Taints) != 1 || nvidia.Taints[0].Key != "nvidia.com/gpu" || nvidia.Taints[0].Effect != "NoSchedule" {
		t.Errorf("taints = %+v", nvidia.Taints)
	}
}
