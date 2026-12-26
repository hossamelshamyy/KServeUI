// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"context"
	"net/http"
	"sort"
	"strings"

	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

type capacityTaint struct {
	Key    string `json:"key"`
	Value  string `json:"value,omitempty"`
	Effect string `json:"effect"`
}

type capacityNode struct {
	Name         string            `json:"name"`
	Allocatable  int64             `json:"allocatable"`
	Allocated    int64             `json:"allocated"`
	Free         int64             `json:"free"`
	Product      string            `json:"product,omitempty"`
	Memory       string            `json:"memory,omitempty"`
	NodeSelector map[string]string `json:"nodeSelector,omitempty"`
	Taints       []capacityTaint   `json:"taints,omitempty"`
}

type capacityResource struct {
	Resource    string          `json:"resource"`
	Allocatable int64           `json:"allocatable"`
	Allocated   int64           `json:"allocated"`
	Free        int64           `json:"free"`
	Products    []string        `json:"products,omitempty"`
	Nodes       []capacityNode  `json:"nodes"`
	Taints      []capacityTaint `json:"taints,omitempty"`
}

type draDeviceClass struct {
	Name   string `json:"name"`
	Driver string `json:"driver,omitempty"`
}

type draInfo struct {
	GroupVersion  string           `json:"groupVersion"`
	DeviceClasses []draDeviceClass `json:"deviceClasses"`
}

type capacityResponse struct {
	Resources []capacityResource `json:"resources"`
	DRA       draInfo            `json:"dra"`
}

// handleCapacity lists every extended resource (accelerator) on the nodes
// with allocatable, allocated and free amounts. Allocation is computed from
// the requests of pods that are bound to each node.
func (s *Server) handleCapacity(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	ctx := r.Context()
	nodes, err := uc.Typed.CoreV1().Nodes().List(ctx, metav1.ListOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}
	pods, err := uc.Typed.CoreV1().Pods("").List(ctx, metav1.ListOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}

	resp := capacityResponse{
		Resources: buildCapacity(nodes.Items, pods.Items),
		DRA:       readDRA(ctx, uc),
	}
	writeJSON(w, http.StatusOK, resp)
}

// buildCapacity is a pure function over node and pod lists so it can be
// unit tested with fixtures.
func buildCapacity(nodes []corev1.Node, pods []corev1.Pod) []capacityResource {
	// requests per node and resource
	allocatedByNode := map[string]map[string]int64{}
	for i := range pods {
		pod := &pods[i]
		nodeName := pod.Spec.NodeName
		if nodeName == "" || pod.Status.Phase == corev1.PodSucceeded || pod.Status.Phase == corev1.PodFailed {
			continue
		}
		usage := allocatedByNode[nodeName]
		if usage == nil {
			usage = map[string]int64{}
			allocatedByNode[nodeName] = usage
		}
		for _, container := range pod.Spec.Containers {
			for name, quantity := range container.Resources.Requests {
				if !strings.Contains(string(name), "/") {
					continue
				}
				usage[string(name)] += quantity.Value()
			}
			// Extended resources are not overcommitted: fall back to limits
			// when requests were omitted.
			for name, quantity := range container.Resources.Limits {
				if !strings.Contains(string(name), "/") {
					continue
				}
				if _, ok := container.Resources.Requests[name]; !ok {
					usage[string(name)] += quantity.Value()
				}
			}
		}
	}

	type aggregate struct {
		resource capacityResource
		products map[string]bool
		taints   map[string]capacityTaint
	}
	byResource := map[string]*aggregate{}

	for i := range nodes {
		node := &nodes[i]
		usage := allocatedByNode[node.Name]

		product := ""
		memory := ""
		nodeSelector := map[string]string{}
		for key, value := range node.Labels {
			switch {
			case key == "nvidia.com/gpu.product" || strings.HasSuffix(key, ".product"):
				if product == "" {
					product = value
					nodeSelector[key] = value
				}
			case strings.Contains(key, "gpu.memory") && memory == "":
				memory = value
			}
		}
		taints := make([]capacityTaint, 0, len(node.Spec.Taints))
		for _, taint := range node.Spec.Taints {
			taints = append(taints, capacityTaint{Key: taint.Key, Value: taint.Value, Effect: string(taint.Effect)})
		}
		sort.Slice(taints, func(a, b int) bool {
			if taints[a].Key != taints[b].Key {
				return taints[a].Key < taints[b].Key
			}
			return taints[a].Effect < taints[b].Effect
		})

		for name, quantity := range node.Status.Allocatable {
			resourceName := string(name)
			if !strings.Contains(resourceName, "/") {
				continue
			}
			agg := byResource[resourceName]
			if agg == nil {
				agg = &aggregate{
					resource: capacityResource{Resource: resourceName, Nodes: []capacityNode{}},
					products: map[string]bool{},
					taints:   map[string]capacityTaint{},
				}
				byResource[resourceName] = agg
			}
			allocatable := quantity.Value()
			allocated := usage[resourceName]
			if allocated > allocatable {
				allocated = allocatable
			}
			nodeEntry := capacityNode{
				Name:        node.Name,
				Allocatable: allocatable,
				Allocated:   allocated,
				Free:        allocatable - allocated,
				Product:     product,
				Memory:      memory,
				Taints:      taints,
			}
			if len(nodeSelector) > 0 {
				nodeEntry.NodeSelector = nodeSelector
			}
			agg.resource.Nodes = append(agg.resource.Nodes, nodeEntry)
			agg.resource.Allocatable += allocatable
			agg.resource.Allocated += allocated
			if product != "" {
				agg.products[product] = true
			}
			for _, taint := range taints {
				agg.taints[taint.Key+"/"+taint.Value+"/"+taint.Effect] = taint
			}
		}
	}

	resources := make([]capacityResource, 0, len(byResource))
	for _, agg := range byResource {
		agg.resource.Free = agg.resource.Allocatable - agg.resource.Allocated
		agg.resource.Products = make([]string, 0, len(agg.products))
		for product := range agg.products {
			agg.resource.Products = append(agg.resource.Products, product)
		}
		sort.Strings(agg.resource.Products)
		agg.resource.Taints = make([]capacityTaint, 0, len(agg.taints))
		for _, taint := range agg.taints {
			agg.resource.Taints = append(agg.resource.Taints, taint)
		}
		sort.Slice(agg.resource.Taints, func(a, b int) bool {
			if agg.resource.Taints[a].Key != agg.resource.Taints[b].Key {
				return agg.resource.Taints[a].Key < agg.resource.Taints[b].Key
			}
			return agg.resource.Taints[a].Effect < agg.resource.Taints[b].Effect
		})
		sort.Slice(agg.resource.Nodes, func(a, b int) bool {
			return agg.resource.Nodes[a].Name < agg.resource.Nodes[b].Name
		})
		resources = append(resources, agg.resource)
	}
	sort.Slice(resources, func(a, b int) bool { return resources[a].Resource < resources[b].Resource })
	return resources
}

// readDRA lists DeviceClass objects when the cluster serves the DRA API.
// Missing CRDs and permission errors simply mean no DRA devices are reported.
func readDRA(ctx context.Context, uc *auth.UserClients) draInfo {
	info := draInfo{GroupVersion: "resource.k8s.io/v1", DeviceClasses: []draDeviceClass{}}
	gvr := schema.GroupVersionResource{Group: "resource.k8s.io", Version: "v1", Resource: "deviceclasses"}
	list, err := uc.Dynamic.Resource(gvr).List(ctx, metav1.ListOptions{})
	if err != nil {
		return info
	}
	for i := range list.Items {
		item := &list.Items[i]
		driver := ""
		if value, found, _ := unstructured.NestedString(item.Object, "spec", "driver"); found {
			driver = value
		}
		info.DeviceClasses = append(info.DeviceClasses, draDeviceClass{Name: item.GetName(), Driver: driver})
	}
	sort.Slice(info.DeviceClasses, func(a, b int) bool {
		return info.DeviceClasses[a].Name < info.DeviceClasses[b].Name
	})
	return info
}

type quotaInfo struct {
	Name string            `json:"name"`
	Hard map[string]string `json:"hard"`
	Used map[string]string `json:"used"`
}

type limitRangeItemInfo struct {
	Type    string            `json:"type"`
	Max     map[string]string `json:"max,omitempty"`
	Default map[string]string `json:"default,omitempty"`
}

type limitRangeInfo struct {
	Name   string               `json:"name"`
	Limits []limitRangeItemInfo `json:"limits"`
}

type quotasResponse struct {
	Namespace   string           `json:"namespace"`
	Quotas      []quotaInfo      `json:"quotas"`
	LimitRanges []limitRangeInfo `json:"limitRanges"`
}

func resourceListToStrings(list corev1.ResourceList) map[string]string {
	out := make(map[string]string, len(list))
	for name, quantity := range list {
		out[string(name)] = quantity.String()
	}
	return out
}

// handleQuotas returns ResourceQuotas and LimitRanges of a namespace so the
// accelerator picker can cap what a user may request.
func (s *Server) handleQuotas(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	namespace := r.PathValue("namespace")
	ctx := r.Context()

	quotas, err := uc.Typed.CoreV1().ResourceQuotas(namespace).List(ctx, metav1.ListOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}
	limitRanges, err := uc.Typed.CoreV1().LimitRanges(namespace).List(ctx, metav1.ListOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}

	resp := quotasResponse{
		Namespace:   namespace,
		Quotas:      make([]quotaInfo, 0, len(quotas.Items)),
		LimitRanges: make([]limitRangeInfo, 0, len(limitRanges.Items)),
	}
	for _, quota := range quotas.Items {
		resp.Quotas = append(resp.Quotas, quotaInfo{
			Name: quota.Name,
			Hard: resourceListToStrings(quota.Spec.Hard),
			Used: resourceListToStrings(quota.Status.Used),
		})
	}
	for _, limitRange := range limitRanges.Items {
		info := limitRangeInfo{Name: limitRange.Name, Limits: make([]limitRangeItemInfo, 0, len(limitRange.Spec.Limits))}
		for _, item := range limitRange.Spec.Limits {
			info.Limits = append(info.Limits, limitRangeItemInfo{
				Type:    string(item.Type),
				Max:     resourceListToStrings(item.Max),
				Default: resourceListToStrings(item.Default),
			})
		}
		resp.LimitRanges = append(resp.LimitRanges, info)
	}
	sort.Slice(resp.Quotas, func(a, b int) bool { return resp.Quotas[a].Name < resp.Quotas[b].Name })
	writeJSON(w, http.StatusOK, resp)
}
