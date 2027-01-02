// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strings"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

type graphContainer struct {
	Name         string `json:"name"`
	Image        string `json:"image,omitempty"`
	Ready        bool   `json:"ready"`
	RestartCount int64  `json:"restartCount,omitempty"`
}

type graphNode struct {
	ID         string           `json:"id"`
	Group      string           `json:"group"`
	Version    string           `json:"version"`
	Resource   string           `json:"resource"`
	Kind       string           `json:"kind"`
	Namespace  string           `json:"namespace,omitempty"`
	Name       string           `json:"name"`
	Layer      string           `json:"layer"`
	Tier       int              `json:"tier"`
	State      string           `json:"state"`
	Detail     string           `json:"detail,omitempty"`
	Containers []graphContainer `json:"containers,omitempty"`
}

type graphEdge struct {
	From     string `json:"from"`
	To       string `json:"to"`
	Type     string `json:"type"`
	Evidence string `json:"evidence,omitempty"`
}

type ownedGraph struct {
	Target graphNode   `json:"target"`
	Nodes  []graphNode `json:"nodes"`
	Edges  []graphEdge `json:"edges"`
}

// handleOwnedGraph returns the target and its related resources as a graph of
// nodes and labelled edges for the dependency graph view.
func (s *Server) handleOwnedGraph(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	group := r.PathValue("group")
	if group == "core" {
		group = ""
	}
	version := r.PathValue("version")
	resource := r.PathValue("resource")
	ns := pathNamespace(r)
	name := r.PathValue("name")
	if ns == "" {
		writeError(w, http.StatusBadRequest, "owned graph is only available for namespaced resources (namespace path segment must not be '-')")
		return
	}
	ctx := r.Context()
	target, items, err := s.collectOwned(ctx, uc, group, version, resource, ns, name)
	if err != nil {
		writeKubeError(w, err)
		return
	}
	items = s.collectGraphReferences(ctx, uc, target, ns, items)
	writeJSON(w, http.StatusOK, buildOwnedGraph(target, items))
}

// collectGraphReferences adds gateways, inference pools, ConfigMaps and base
// configs referenced by the target or its routes so the graph can show them.
// Missing or forbidden references are skipped.
func (s *Server) collectGraphReferences(ctx context.Context, uc *auth.UserClients, target *unstructured.Unstructured, ns string, items []ownedItem) []ownedItem {
	seen := map[string]bool{}
	for i := range items {
		seen[items[i].Group+"/"+items[i].Version+"/"+items[i].Resource+"/"+items[i].Namespace+"/"+items[i].Name] = true
	}
	add := func(c ownedCandidate, obj *unstructured.Unstructured) {
		if obj == nil || obj.GetName() == "" {
			return
		}
		key := c.group + "/" + c.version + "/" + c.resource + "/" + obj.GetNamespace() + "/" + obj.GetName()
		if seen[key] {
			return
		}
		seen[key] = true
		items = append(items, ownedItem{
			Group: c.group, Version: c.version, Resource: c.resource, Kind: obj.GetKind(),
			Namespace: obj.GetNamespace(), Name: obj.GetName(), Object: obj.Object,
		})
	}
	get := func(c ownedCandidate, namespace, name string) *unstructured.Unstructured {
		if name == "" {
			return nil
		}
		gvr := schema.GroupVersionResource{Group: c.group, Version: c.version, Resource: c.resource}
		obj, err := uc.Dynamic.Resource(gvr).Namespace(namespace).Get(ctx, name, metav1.GetOptions{})
		if err != nil {
			return nil
		}
		return obj
	}
	gateway := ownedCandidate{"gateway.networking.k8s.io", "v1", "gateways"}
	service := ownedCandidate{"", "v1", "services"}
	configMap := ownedCandidate{"", "v1", "configmaps"}
	poolV1 := ownedCandidate{"inference.networking.k8s.io", "v1", "inferencepools"}
	poolAlpha := ownedCandidate{"inference.networking.x-k8s.io", "v1alpha2", "inferencepools"}
	llmConfig := ownedCandidate{"serving.kserve.io", "v1alpha2", "llminferenceserviceconfigs"}

	for i := 0; i < len(items); i++ {
		item := &items[i]
		switch item.Kind {
		case "HTTPRoute":
			parentRefs, _, _ := unstructured.NestedSlice(item.Object, "spec", "parentRefs")
			for _, raw := range parentRefs {
				ref, ok := raw.(map[string]any)
				if !ok {
					continue
				}
				kind, _ := ref["kind"].(string)
				if kind != "" && kind != "Gateway" {
					continue
				}
				name, _ := ref["name"].(string)
				refNS, _ := ref["namespace"].(string)
				if refNS == "" {
					refNS = item.Namespace
				}
				add(gateway, get(gateway, refNS, name))
			}
			rules, _, _ := unstructured.NestedSlice(item.Object, "spec", "rules")
			for _, rawRule := range rules {
				rule, ok := rawRule.(map[string]any)
				if !ok {
					continue
				}
				backendRefs, _ := rule["backendRefs"].([]any)
				for _, rawBackend := range backendRefs {
					ref, ok := rawBackend.(map[string]any)
					if !ok {
						continue
					}
					kind, _ := ref["kind"].(string)
					if kind == "" {
						kind = "Service"
					}
					name, _ := ref["name"].(string)
					refNS, _ := ref["namespace"].(string)
					if refNS == "" {
						refNS = item.Namespace
					}
					switch kind {
					case "InferencePool":
						if obj := get(poolV1, refNS, name); obj != nil {
							add(poolV1, obj)
						} else {
							add(poolAlpha, get(poolAlpha, refNS, name))
						}
					case "Service":
						add(service, get(service, refNS, name))
					}
				}
			}
		case "InferencePool":
			kind, _, _ := unstructured.NestedString(item.Object, "spec", "endpointPickerRef", "kind")
			if kind == "" {
				kind = "Service"
			}
			if kind != "Service" {
				continue
			}
			name, _, _ := unstructured.NestedString(item.Object, "spec", "endpointPickerRef", "name")
			refNS, _, _ := unstructured.NestedString(item.Object, "spec", "endpointPickerRef", "namespace")
			if refNS == "" {
				refNS = item.Namespace
			}
			add(service, get(service, refNS, name))
		}
	}

	if target.GetKind() != "LLMInferenceService" {
		return items
	}
	gatewayRefs, _, _ := unstructured.NestedSlice(target.Object, "spec", "router", "gateway", "refs")
	for _, raw := range gatewayRefs {
		ref, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		name, _ := ref["name"].(string)
		refNS, _ := ref["namespace"].(string)
		if refNS == "" {
			refNS = ns
		}
		add(gateway, get(gateway, refNS, name))
	}
	// Base configs are looked up in the service namespace first, then the
	// KServe system namespace, matching the controller.
	baseNames := make([]string, 0)
	baseRefs, _, _ := unstructured.NestedSlice(target.Object, "spec", "baseRefs")
	for _, raw := range baseRefs {
		if ref, ok := raw.(map[string]any); ok {
			if name, _ := ref["name"].(string); name != "" {
				baseNames = append(baseNames, name)
			}
		}
	}
	for _, name := range baseNames {
		if obj := get(llmConfig, ns, name); obj != nil {
			add(llmConfig, obj)
			continue
		}
		add(llmConfig, get(llmConfig, s.opts.KserveNamespace, name))
	}
	configName, _, _ := unstructured.NestedString(target.Object, "spec", "router", "scheduler", "config", "ref", "name")
	if configName != "" {
		if obj := get(configMap, ns, configName); obj != nil {
			add(configMap, obj)
		} else {
			add(configMap, get(configMap, s.opts.KserveNamespace, configName))
		}
	}
	poolName, _, _ := unstructured.NestedString(target.Object, "spec", "router", "scheduler", "pool", "ref", "name")
	if poolName != "" {
		if obj := get(poolV1, ns, poolName); obj != nil {
			add(poolV1, obj)
		} else {
			add(poolAlpha, get(poolAlpha, ns, poolName))
		}
	}
	return items
}

func graphNodeID(group, resource, namespace, name string) string {
	if group == "" {
		group = "core"
	}
	if namespace == "" {
		namespace = "-"
	}
	return group + "/" + resource + "/" + namespace + "/" + name
}

func graphLayer(kind, resource string) string {
	switch kind {
	case "Pod":
		return "pod"
	case "Deployment", "LeaderWorkerSet", "StatefulSet", "Configuration", "Revision":
		return "workload"
	case "Service", "Ingress", "VirtualService":
		return "service"
	case "HTTPRoute", "GRPCRoute", "TLSRoute":
		return "route"
	case "Gateway", "GatewayClass":
		return "gateway"
	case "InferencePool", "InferenceModel", "InferenceObjective":
		return "routing"
	case "HorizontalPodAutoscaler", "ScaledObject":
		return "autoscaling"
	case "ConfigMap", "Secret", "LLMInferenceServiceConfig":
		return "config"
	case "PersistentVolumeClaim", "PersistentVolume":
		return "storage"
	default:
		return "other"
	}
}

// graphTier returns the hierarchical column for a node: the target, KServe
// custom resources, Gateway API resources, native Kubernetes resources and
// finally pods.
func graphTier(kind string) int {
	switch kind {
	case "LLMInferenceServiceConfig", "ServingRuntime", "ClusterServingRuntime",
		"InferencePool", "InferenceModel", "InferenceObjective", "InferenceModelRewrite",
		"KernelCache", "KernelCacheCapture", "KernelCacheNodeGroup", "KernelCacheNode":
		return 1
	case "HTTPRoute", "GRPCRoute", "TLSRoute", "Gateway", "GatewayClass":
		return 2
	case "Pod":
		return 4
	default:
		return 3
	}
}

func objectState(obj map[string]any) (state, detail string) {
	conditions, _, _ := unstructured.NestedSlice(obj, "status", "conditions")
	for _, raw := range conditions {
		condition, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		conditionType, _ := condition["type"].(string)
		if conditionType != "Ready" && conditionType != "Programmed" && conditionType != "Available" {
			continue
		}
		status, _ := condition["status"].(string)
		reason, _ := condition["reason"].(string)
		switch status {
		case "True":
			return "ready", reason
		case "False":
			return "not-ready", reason
		}
	}
	phase, _, _ := unstructured.NestedString(obj, "status", "phase")
	if phase != "" {
		switch strings.ToLower(phase) {
		case "running":
			return "ready", phase
		case "pending":
			return "pending", phase
		case "failed":
			return "failed", phase
		case "succeeded":
			return "succeeded", phase
		default:
			return "unknown", phase
		}
	}
	desired, foundDesired, _ := unstructured.NestedInt64(obj, "status", "replicas")
	ready, _, _ := unstructured.NestedInt64(obj, "status", "readyReplicas")
	if !foundDesired {
		if specReplicas, found, _ := unstructured.NestedInt64(obj, "spec", "replicas"); found {
			desired, foundDesired = specReplicas, true
		}
	}
	if foundDesired {
		detail = fmt.Sprintf("%d/%d ready", ready, desired)
		if desired > 0 && ready >= desired {
			return "ready", detail
		}
		return "not-ready", detail
	}
	return "unknown", ""
}

func podContainers(obj map[string]any) []graphContainer {
	statuses, _, _ := unstructured.NestedSlice(obj, "status", "containerStatuses")
	readyByName := map[string]graphContainer{}
	for _, raw := range statuses {
		item, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		name, _ := item["name"].(string)
		image, _ := item["image"].(string)
		ready, _ := item["ready"].(bool)
		restarts, _ := item["restartCount"].(int64)
		if restarts == 0 {
			if floatRestarts, ok := item["restartCount"].(float64); ok {
				restarts = int64(floatRestarts)
			}
		}
		readyByName[name] = graphContainer{Name: name, Image: image, Ready: ready, RestartCount: restarts}
	}
	containers, _, _ := unstructured.NestedSlice(obj, "spec", "containers")
	out := make([]graphContainer, 0, len(containers))
	for _, raw := range containers {
		item, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		name, _ := item["name"].(string)
		image, _ := item["image"].(string)
		container := readyByName[name]
		container.Name = name
		if container.Image == "" {
			container.Image = image
		}
		out = append(out, container)
	}
	return out
}

func podReady(obj map[string]any) bool {
	conditions, _, _ := unstructured.NestedSlice(obj, "status", "conditions")
	for _, raw := range conditions {
		condition, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		if condition["type"] == "Ready" && condition["status"] == "True" {
			return true
		}
	}
	return false
}

func labelsContain(selector map[string]any, labels map[string]string) bool {
	if len(selector) == 0 {
		return false
	}
	for key, raw := range selector {
		value, ok := raw.(string)
		if !ok || labels[key] != value {
			return false
		}
	}
	return true
}

func mapStringAny(value map[string]string) map[string]any {
	out := make(map[string]any, len(value))
	for key, item := range value {
		out[key] = item
	}
	return out
}

// buildOwnedGraph is a pure function over the target and related objects so
// the relationship rules can be unit tested without a cluster.
func buildOwnedGraph(target *unstructured.Unstructured, items []ownedItem) ownedGraph {
	all := make([]ownedItem, 0, len(items)+1)
	all = append(all, ownedItem{
		Group: target.GroupVersionKind().Group, Version: target.GroupVersionKind().Version,
		Resource: strings.ToLower(target.GetKind()) + "s", Kind: target.GetKind(),
		Namespace: target.GetNamespace(), Name: target.GetName(), Object: target.Object,
	})
	for _, item := range items {
		if item.Name == "" || (item.Kind == target.GetKind() && item.Name == target.GetName() && item.Namespace == target.GetNamespace()) {
			continue
		}
		all = append(all, item)
	}
	nodes := make([]graphNode, 0, len(all))
	idByObject := map[*ownedItem]string{}
	byKindName := map[string]int{}
	byResourceName := map[string]int{}
	for i := range all {
		item := &all[i]
		id := graphNodeID(item.Group, item.Resource, item.Namespace, item.Name)
		idByObject[item] = id
		layer := graphLayer(item.Kind, item.Resource)
		state, detail := objectState(item.Object)
		if item.Kind == "Pod" {
			if podReady(item.Object) {
				state = "ready"
			} else if phase, _, _ := unstructured.NestedString(item.Object, "status", "phase"); phase != "" {
				state = strings.ToLower(phase)
			}
			statuses, _, _ := unstructured.NestedSlice(item.Object, "status", "containerStatuses")
			ready := 0
			restarts := int64(0)
			for _, raw := range statuses {
				if status, ok := raw.(map[string]any); ok {
					if okReady, _ := status["ready"].(bool); okReady {
						ready++
					}
					if value, ok := status["restartCount"].(int64); ok {
						restarts += value
					} else if value, ok := status["restartCount"].(float64); ok {
						restarts += int64(value)
					}
				}
			}
			phase, _, _ := unstructured.NestedString(item.Object, "status", "phase")
			detail = strings.TrimSpace(fmt.Sprintf("%s · %d/%d containers ready", phase, ready, len(statuses)))
			if restarts > 0 {
				detail += fmt.Sprintf(" · %d restarts", restarts)
			}
		}
		if i == 0 {
			layer = "target"
		}
		tier := graphTier(item.Kind)
		if i == 0 {
			layer = "target"
			tier = 0
		}
		nodes = append(nodes, graphNode{
			ID: id, Group: item.Group, Version: item.Version, Resource: item.Resource,
			Kind: item.Kind, Namespace: item.Namespace, Name: item.Name, Layer: layer,
			Tier: tier, State: state, Detail: detail, Containers: podContainers(item.Object),
		})
		byKindName[item.Kind+"/"+item.Namespace+"/"+item.Name] = i
		byResourceName[item.Resource+"/"+item.Namespace+"/"+item.Name] = i
	}

	edges := make([]graphEdge, 0)
	seenEdges := map[string]bool{}
	addEdge := func(from, to int, edgeType, evidence string) {
		if from == to || from < 0 || to < 0 || from >= len(all) || to >= len(all) {
			return
		}
		key := fmt.Sprintf("%d>%d:%s", from, to, edgeType)
		if seenEdges[key] {
			return
		}
		seenEdges[key] = true
		edges = append(edges, graphEdge{From: idByObject[&all[from]], To: idByObject[&all[to]], Type: edgeType, Evidence: evidence})
	}
	findKind := func(kind, namespace, name string) int {
		if i, ok := byKindName[kind+"/"+namespace+"/"+name]; ok {
			return i
		}
		if i, ok := byKindName[kind+"/"+"/"+name]; ok {
			return i
		}
		return -1
	}
	findPodIndexes := func(selector map[string]any, namespace string) []int {
		indexes := make([]int, 0)
		for i := range all {
			if all[i].Kind != "Pod" || (namespace != "" && all[i].Namespace != namespace) {
				continue
			}
			labelMap, _, _ := unstructured.NestedStringMap(all[i].Object, "metadata", "labels")
			if labelsContain(selector, labelMap) {
				indexes = append(indexes, i)
			}
		}
		return indexes
	}

	for i := range all {
		item := &all[i]
		if i == 0 {
			continue
		}
		// Owner references between owned objects.
		ownerRefs, _, _ := unstructured.NestedSlice(item.Object, "metadata", "ownerReferences")
		for _, ref := range ownerRefs {
			owner, ok := ref.(map[string]any)
			if !ok {
				continue
			}
			kind, _ := owner["kind"].(string)
			name, _ := owner["name"].(string)
			if parent := findKind(kind, item.Namespace, name); parent >= 0 {
				addEdge(parent, i, "owner", fmt.Sprintf("%s owns %s", kind, item.Name))
			}
		}
		switch item.Kind {
		case "Deployment", "LeaderWorkerSet", "StatefulSet":
			if selector, found, _ := unstructured.NestedMap(item.Object, "spec", "selector", "matchLabels"); found {
				for _, pod := range findPodIndexes(selector, item.Namespace) {
					addEdge(i, pod, "selector", fmt.Sprintf("%s selector matches pod labels", item.Kind))
				}
			}
		case "Service":
			if selector, found, _ := unstructured.NestedStringMap(item.Object, "spec", "selector"); found {
				for _, pod := range findPodIndexes(mapStringAny(selector), item.Namespace) {
					addEdge(i, pod, "service", "Service selector matches pod labels")
				}
			}
		case "InferencePool":
			if selector, found, _ := unstructured.NestedMap(item.Object, "spec", "selector", "matchLabels"); found {
				for _, pod := range findPodIndexes(selector, item.Namespace) {
					addEdge(i, pod, "pool", "InferencePool selector matches pod labels")
				}
			}
			pickerKind, _, _ := unstructured.NestedString(item.Object, "spec", "endpointPickerRef", "kind")
			if pickerKind == "" {
				pickerKind = "Service"
			}
			pickerName, _, _ := unstructured.NestedString(item.Object, "spec", "endpointPickerRef", "name")
			pickerNS, _, _ := unstructured.NestedString(item.Object, "spec", "endpointPickerRef", "namespace")
			if pickerNS == "" {
				pickerNS = item.Namespace
			}
			if picker := findKind(pickerKind, pickerNS, pickerName); picker >= 0 {
				addEdge(i, picker, "reference", fmt.Sprintf("InferencePool endpointPickerRef %s/%s", pickerKind, pickerName))
			}
		case "HTTPRoute":
			parentRefs, _, _ := unstructured.NestedSlice(item.Object, "spec", "parentRefs")
			for _, raw := range parentRefs {
				ref, ok := raw.(map[string]any)
				if !ok {
					continue
				}
				kind, _ := ref["kind"].(string)
				if kind != "" && kind != "Gateway" {
					continue
				}
				name, _ := ref["name"].(string)
				refNS, _ := ref["namespace"].(string)
				if refNS == "" {
					refNS = item.Namespace
				}
				if parent := findKind("Gateway", refNS, name); parent >= 0 {
					addEdge(parent, i, "route", fmt.Sprintf("HTTPRoute parentRef %s", name))
				}
			}
			rules, _, _ := unstructured.NestedSlice(item.Object, "spec", "rules")
			for _, rawRule := range rules {
				rule, ok := rawRule.(map[string]any)
				if !ok {
					continue
				}
				backendRefs, _ := rule["backendRefs"].([]any)
				for _, rawBackend := range backendRefs {
					ref, ok := rawBackend.(map[string]any)
					if !ok {
						continue
					}
					kind, _ := ref["kind"].(string)
					if kind == "" {
						kind = "Service"
					}
					name, _ := ref["name"].(string)
					refNS, _ := ref["namespace"].(string)
					if refNS == "" {
						refNS = item.Namespace
					}
					if backend := findKind(kind, refNS, name); backend >= 0 {
						addEdge(i, backend, "backend", fmt.Sprintf("HTTPRoute backendRef %s/%s", kind, name))
					}
				}
			}
		case "HorizontalPodAutoscaler":
			kind, _, _ := unstructured.NestedString(item.Object, "spec", "scaleTargetRef", "kind")
			name, _, _ := unstructured.NestedString(item.Object, "spec", "scaleTargetRef", "name")
			if targetIndex := findKind(kind, item.Namespace, name); targetIndex >= 0 {
				addEdge(i, targetIndex, "scale", fmt.Sprintf("HPA scales %s/%s", kind, name))
			}
		case "ScaledObject":
			kind, _, _ := unstructured.NestedString(item.Object, "spec", "scaleTargetRef", "kind")
			if kind == "" {
				kind = "Deployment"
			}
			name, _, _ := unstructured.NestedString(item.Object, "spec", "scaleTargetRef", "name")
			if targetIndex := findKind(kind, item.Namespace, name); targetIndex >= 0 {
				addEdge(i, targetIndex, "scale", fmt.Sprintf("ScaledObject scales %s/%s", kind, name))
			}
		}
	}

	if target.GetKind() == "LLMInferenceService" {
		targetIndex := 0
		gatewayRefs, _, _ := unstructured.NestedSlice(target.Object, "spec", "router", "gateway", "refs")
		for _, raw := range gatewayRefs {
			ref, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			name, _ := ref["name"].(string)
			refNS, _ := ref["namespace"].(string)
			if refNS == "" {
				refNS = target.GetNamespace()
			}
			if index := findKind("Gateway", refNS, name); index >= 0 {
				addEdge(targetIndex, index, "reference", fmt.Sprintf("router.gateway.refs[%s]", name))
			}
		}
		baseRefs, _, _ := unstructured.NestedSlice(target.Object, "spec", "baseRefs")
		for _, raw := range baseRefs {
			ref, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			name, _ := ref["name"].(string)
			if index := findKind("LLMInferenceServiceConfig", target.GetNamespace(), name); index >= 0 {
				addEdge(targetIndex, index, "config", fmt.Sprintf("baseRefs[%s]", name))
			} else if index := findKind("LLMInferenceServiceConfig", "", name); index >= 0 {
				addEdge(targetIndex, index, "config", fmt.Sprintf("baseRefs[%s]", name))
			}
		}
		if name, _, _ := unstructured.NestedString(target.Object, "spec", "router", "scheduler", "config", "ref", "name"); name != "" {
			if index := findKind("ConfigMap", target.GetNamespace(), name); index >= 0 {
				addEdge(targetIndex, index, "config", fmt.Sprintf("scheduler.config.ref[%s]", name))
			} else if index := findKind("ConfigMap", "", name); index >= 0 {
				addEdge(targetIndex, index, "config", fmt.Sprintf("scheduler.config.ref[%s]", name))
			}
		}
		if name, _, _ := unstructured.NestedString(target.Object, "spec", "router", "scheduler", "pool", "ref", "name"); name != "" {
			if index := findKind("InferencePool", target.GetNamespace(), name); index >= 0 {
				addEdge(targetIndex, index, "pool", fmt.Sprintf("scheduler.pool.ref[%s]", name))
			}
		}
	}

	// Anything not reached by a more specific edge hangs directly off the target.
	hasIncoming := map[int]bool{}
	for _, edge := range edges {
		for i := range all {
			if idByObject[&all[i]] == edge.To {
				hasIncoming[i] = true
				break
			}
		}
	}
	for i := 1; i < len(all); i++ {
		if !hasIncoming[i] {
			addEdge(0, i, "owner", "related to "+target.GetKind())
		}
	}

	sort.SliceStable(nodes, func(i, j int) bool {
		if nodes[i].Tier != nodes[j].Tier {
			return nodes[i].Tier < nodes[j].Tier
		}
		if nodes[i].Layer != nodes[j].Layer {
			return nodes[i].Layer < nodes[j].Layer
		}
		if nodes[i].Kind != nodes[j].Kind {
			return nodes[i].Kind < nodes[j].Kind
		}
		return nodes[i].Name < nodes[j].Name
	})
	// Keep the target as nodes[0] for convenient rendering.
	for i := range nodes {
		if nodes[i].ID == idByObject[&all[0]] && i != 0 {
			nodes[0], nodes[i] = nodes[i], nodes[0]
			break
		}
	}
	return ownedGraph{Target: nodes[0], Nodes: nodes[1:], Edges: edges}
}
