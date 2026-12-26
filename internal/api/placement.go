// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"net/http"
	"sort"

	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

const (
	maxPlacementKeys         = 1000
	maxPlacementValuesPerKey = 500
)

type placementTaint struct {
	Key    string `json:"key"`
	Value  string `json:"value,omitempty"`
	Effect string `json:"effect"`
}

type placementNode struct {
	Name         string            `json:"name"`
	Labels       map[string]string `json:"labels"`
	Taints       []placementTaint  `json:"taints"`
	CPU          int64             `json:"cpu"`
	Memory       int64             `json:"memory"`
	Accelerators map[string]int64  `json:"accelerators,omitempty"`
}

type placementLabelValue struct {
	Value string   `json:"value"`
	Nodes []string `json:"nodes"`
}

type placementLabel struct {
	Key    string                `json:"key"`
	Values []placementLabelValue `json:"values"`
}

type placementTaintValue struct {
	Key    string   `json:"key"`
	Value  string   `json:"value,omitempty"`
	Effect string   `json:"effect"`
	Nodes  []string `json:"nodes"`
}

type placementResponse struct {
	Nodes     []placementNode       `json:"nodes"`
	Labels    []placementLabel      `json:"labels"`
	Taints    []placementTaintValue `json:"taints"`
	Truncated bool                  `json:"truncated"`
}

// handlePlacement lists the scheduling facts of every node the user may
// read: node labels with the values observed on the cluster, taints and
// allocatable resources. Large label sets are capped and reported as
// truncated; the API server's 403 is passed through.
func (s *Server) handlePlacement(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	nodes, err := uc.Typed.CoreV1().Nodes().List(r.Context(), metav1.ListOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, buildPlacement(nodes.Items))
}

// buildPlacement is a pure aggregation over the node list so it can be unit
// tested without a cluster.
func buildPlacement(nodes []corev1.Node) placementResponse {
	resp := placementResponse{
		Nodes:  make([]placementNode, 0, len(nodes)),
		Labels: []placementLabel{},
		Taints: []placementTaintValue{},
	}

	labelValues := map[string]map[string]map[string]bool{}
	taintValues := map[string]map[string]bool{}

	for i := range nodes {
		node := &nodes[i]
		labels := make(map[string]string, len(node.Labels))
		for key, value := range node.Labels {
			labels[key] = value
			if labelValues[key] == nil {
				labelValues[key] = map[string]map[string]bool{}
			}
			if labelValues[key][value] == nil {
				labelValues[key][value] = map[string]bool{}
			}
			labelValues[key][value][node.Name] = true
		}

		taints := make([]placementTaint, 0, len(node.Spec.Taints))
		for _, taint := range node.Spec.Taints {
			entry := placementTaint{Key: taint.Key, Value: taint.Value, Effect: string(taint.Effect)}
			taints = append(taints, entry)
			key := taint.Key + "\x00" + taint.Value + "\x00" + string(taint.Effect)
			if taintValues[key] == nil {
				taintValues[key] = map[string]bool{}
			}
			taintValues[key][node.Name] = true
		}
		sort.Slice(taints, func(a, b int) bool {
			if taints[a].Key != taints[b].Key {
				return taints[a].Key < taints[b].Key
			}
			if taints[a].Value != taints[b].Value {
				return taints[a].Value < taints[b].Value
			}
			return taints[a].Effect < taints[b].Effect
		})

		entry := placementNode{
			Name:   node.Name,
			Labels: labels,
			Taints: taints,
		}
		for name, quantity := range node.Status.Allocatable {
			switch {
			case name == corev1.ResourceCPU:
				entry.CPU = quantity.MilliValue()
			case name == corev1.ResourceMemory:
				entry.Memory = quantity.Value()
			case isExtendedResourceName(string(name)):
				if entry.Accelerators == nil {
					entry.Accelerators = map[string]int64{}
				}
				entry.Accelerators[string(name)] = quantity.Value()
			}
		}
		resp.Nodes = append(resp.Nodes, entry)
	}
	sort.Slice(resp.Nodes, func(a, b int) bool {
		return resp.Nodes[a].Name < resp.Nodes[b].Name
	})

	keys := make([]string, 0, len(labelValues))
	for key := range labelValues {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	if len(keys) > maxPlacementKeys {
		keys = keys[:maxPlacementKeys]
		resp.Truncated = true
	}
	for _, key := range keys {
		values := make([]string, 0, len(labelValues[key]))
		for value := range labelValues[key] {
			values = append(values, value)
		}
		sort.Strings(values)
		if len(values) > maxPlacementValuesPerKey {
			values = values[:maxPlacementValuesPerKey]
			resp.Truncated = true
		}
		item := placementLabel{
			Key:    key,
			Values: make([]placementLabelValue, 0, len(values)),
		}
		for _, value := range values {
			item.Values = append(item.Values, placementLabelValue{
				Value: value,
				Nodes: sortedNodeNames(labelValues[key][value]),
			})
		}
		resp.Labels = append(resp.Labels, item)
	}

	taintKeys := make([]string, 0, len(taintValues))
	for key := range taintValues {
		taintKeys = append(taintKeys, key)
	}
	sort.Strings(taintKeys)
	if len(taintKeys) > maxPlacementKeys {
		taintKeys = taintKeys[:maxPlacementKeys]
		resp.Truncated = true
	}
	for _, key := range taintKeys {
		parts := splitTaintKey(key)
		resp.Taints = append(resp.Taints, placementTaintValue{
			Key:    parts[0],
			Value:  parts[1],
			Effect: parts[2],
			Nodes:  sortedNodeNames(taintValues[key]),
		})
	}
	return resp
}

func sortedNodeNames(set map[string]bool) []string {
	out := make([]string, 0, len(set))
	for name := range set {
		out = append(out, name)
	}
	sort.Strings(out)
	return out
}

func splitTaintKey(key string) [3]string {
	var parts [3]string
	start := 0
	index := 0
	for i := 0; i < len(key) && index < 2; i++ {
		if key[i] == 0 {
			parts[index] = key[start:i]
			index++
			start = i + 1
		}
	}
	if index < 3 {
		parts[index] = key[start:]
	}
	return parts
}
