// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"fmt"
	"testing"

	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
)

func TestBuildPlacement(t *testing.T) {
	nodes := []corev1.Node{
		{
			ObjectMeta: metav1.ObjectMeta{
				Name: "node-b",
				Labels: map[string]string{
					"kubernetes.io/hostname":      "node-b",
					"topology.kubernetes.io/zone": "zone-b",
					"nvidia.com/gpu.product":      "NVIDIA-A100",
				},
			},
			Spec: corev1.NodeSpec{
				Taints: []corev1.Taint{{Key: "dedicated", Value: "ml", Effect: corev1.TaintEffectNoSchedule}},
			},
			Status: corev1.NodeStatus{Allocatable: corev1.ResourceList{
				corev1.ResourceCPU:    resource.MustParse("8"),
				corev1.ResourceMemory: resource.MustParse("16Gi"),
				"nvidia.com/gpu":      resource.MustParse("2"),
			}},
		},
		{
			ObjectMeta: metav1.ObjectMeta{
				Name: "node-a",
				Labels: map[string]string{
					"kubernetes.io/hostname":      "node-a",
					"topology.kubernetes.io/zone": "zone-a",
				},
			},
			Status: corev1.NodeStatus{Allocatable: corev1.ResourceList{
				corev1.ResourceCPU:    resource.MustParse("4"),
				corev1.ResourceMemory: resource.MustParse("8Gi"),
			}},
		},
	}

	got := buildPlacement(nodes)
	if got.Truncated {
		t.Error("small node list should not be truncated")
	}
	if len(got.Nodes) != 2 || got.Nodes[0].Name != "node-a" || got.Nodes[1].Name != "node-b" {
		t.Fatalf("nodes = %+v, want sorted node-a then node-b", got.Nodes)
	}
	nodeA := got.Nodes[0]
	if nodeA.CPU != 4000 || nodeA.Memory != 8<<30 || nodeA.Accelerators != nil {
		t.Errorf("node-a capacity = %+v", nodeA)
	}
	nodeB := got.Nodes[1]
	if nodeB.CPU != 8000 || nodeB.Memory != 16<<30 || nodeB.Accelerators["nvidia.com/gpu"] != 2 {
		t.Errorf("node-b capacity = %+v", nodeB)
	}
	if len(nodeB.Taints) != 1 || nodeB.Taints[0].Key != "dedicated" || nodeB.Taints[0].Effect != "NoSchedule" {
		t.Errorf("node-b taints = %+v", nodeB.Taints)
	}

	labels := map[string]placementLabel{}
	for _, label := range got.Labels {
		labels[label.Key] = label
	}
	zone := labels["topology.kubernetes.io/zone"]
	if len(zone.Values) != 2 || zone.Values[0].Value != "zone-a" || zone.Values[1].Value != "zone-b" {
		t.Errorf("zone label = %+v", zone)
	}
	if len(zone.Values[1].Nodes) != 1 || zone.Values[1].Nodes[0] != "node-b" {
		t.Errorf("zone-b nodes = %+v", zone.Values[1].Nodes)
	}
	if len(got.Taints) != 1 || got.Taints[0].Key != "dedicated" || got.Taints[0].Value != "ml" ||
		got.Taints[0].Effect != "NoSchedule" || len(got.Taints[0].Nodes) != 1 ||
		got.Taints[0].Nodes[0] != "node-b" {
		t.Errorf("aggregated taints = %+v", got.Taints)
	}
}

func TestBuildPlacementCapsLargeLabelSets(t *testing.T) {
	labels := map[string]string{}
	node := corev1.Node{ObjectMeta: metav1.ObjectMeta{Name: "many", Labels: labels}}
	for keyIndex := 0; keyIndex < maxPlacementKeys+5; keyIndex++ {
		labels[fmt.Sprintf("example.com/key-%04d", keyIndex)] = "value"
	}
	node.Labels = labels
	// One key with more values than the cap.
	for i := 0; i < maxPlacementValuesPerKey+5; i++ {
		labels[fmt.Sprintf("example.com/many-%04d", i)] = fmt.Sprintf("v-%04d", i)
	}
	got := buildPlacement([]corev1.Node{node})
	if !got.Truncated {
		t.Error("large label sets should set truncated")
	}
	if len(got.Labels) > maxPlacementKeys {
		t.Errorf("got %d label keys, want at most %d", len(got.Labels), maxPlacementKeys)
	}
}
