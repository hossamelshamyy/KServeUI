// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"net/http"
	"sort"
	"strings"

	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

const (
	inferenceServiceLabel    = "serving.kserve.io/inferenceservice"
	appPartOfLabel           = "app.kubernetes.io/part-of"
	appNameLabel             = "app.kubernetes.io/name"
	llmInferenceServiceValue = "llminferenceservice"
)

// ResourceAmounts is a request or allocation summary. CPU is in millicores,
// memory in bytes and each accelerator is counted in whole units.
type ResourceAmounts struct {
	CPU          int64            `json:"cpu"`
	Memory       int64            `json:"memory"`
	Accelerators map[string]int64 `json:"accelerators,omitempty"`
}

// NodeAllocation is the allocatable capacity of one node.
type NodeAllocation struct {
	Name         string           `json:"name"`
	CPU          int64            `json:"cpu"`
	Memory       int64            `json:"memory"`
	Accelerators map[string]int64 `json:"accelerators,omitempty"`
}

// CapacitySummary is the allocatable capacity of the cluster.
type CapacitySummary struct {
	CPU          int64            `json:"cpu"`
	Memory       int64            `json:"memory"`
	Accelerators map[string]int64 `json:"accelerators,omitempty"`
	Nodes        []NodeAllocation `json:"nodes"`
}

// NamespaceAllocation is the sum of pod requests in one namespace.
type NamespaceAllocation struct {
	Namespace string          `json:"namespace"`
	Allocated ResourceAmounts `json:"allocated"`
}

// WorkloadAllocation is the resources requested by the pods of one model.
type WorkloadAllocation struct {
	Kind      string          `json:"kind"`
	Namespace string          `json:"namespace"`
	Name      string          `json:"name"`
	Requests  ResourceAmounts `json:"requests"`
	Pods      int             `json:"pods"`
	ReadyPods int             `json:"readyPods"`
}

// QuotaReport is one ResourceQuota with its hard limits and used amounts.
type QuotaReport struct {
	Namespace string            `json:"namespace"`
	Name      string            `json:"name"`
	Hard      map[string]string `json:"hard"`
	Used      map[string]string `json:"used"`
}

// AllocationsResponse is the payload of GET /api/v1/cluster/allocations.
type AllocationsResponse struct {
	Capacity   CapacitySummary       `json:"capacity"`
	Allocated  ResourceAmounts       `json:"allocated"`
	Namespaces []NamespaceAllocation `json:"namespaces"`
	Workloads  []WorkloadAllocation  `json:"workloads"`
	Quotas     []QuotaReport         `json:"quotas"`
}

func emptyAmounts() ResourceAmounts {
	return ResourceAmounts{Accelerators: map[string]int64{}}
}

func addAmounts(target *ResourceAmounts, source ResourceAmounts) {
	target.CPU += source.CPU
	target.Memory += source.Memory
	if target.Accelerators == nil && len(source.Accelerators) > 0 {
		target.Accelerators = map[string]int64{}
	}
	for name, value := range source.Accelerators {
		target.Accelerators[name] += value
	}
}

func isExtendedResourceName(name string) bool {
	return strings.Contains(name, "/")
}

// containerRequest returns the request of one container for a resource.
// For CPU and memory a missing request defaults to the limit, mirroring how
// the API server fills requests. Extended resources fall back to limits too.
func containerRequest(res corev1.ResourceRequirements, name corev1.ResourceName) int64 {
	if quantity, ok := res.Requests[name]; ok {
		return quantityValue(name, quantity)
	}
	if quantity, ok := res.Limits[name]; ok {
		return quantityValue(name, quantity)
	}
	return 0
}

func quantityValue(name corev1.ResourceName, quantity resource.Quantity) int64 {
	if name == corev1.ResourceCPU {
		return quantity.MilliValue()
	}
	return quantity.Value()
}

// podRequests computes the effective requests of a pod with the kubelet rule:
// for every resource the greater of the sum of the app containers and the
// largest init container request, plus pod overhead.
func podRequests(pod *corev1.Pod) ResourceAmounts {
	keys := map[corev1.ResourceName]bool{corev1.ResourceCPU: true, corev1.ResourceMemory: true}
	gather := func(res corev1.ResourceRequirements) {
		for name := range res.Requests {
			if isExtendedResourceName(string(name)) {
				keys[name] = true
			}
		}
		for name := range res.Limits {
			if isExtendedResourceName(string(name)) {
				keys[name] = true
			}
		}
	}
	for i := range pod.Spec.Containers {
		gather(pod.Spec.Containers[i].Resources)
	}
	for i := range pod.Spec.InitContainers {
		gather(pod.Spec.InitContainers[i].Resources)
	}
	for name := range pod.Spec.Overhead {
		if isExtendedResourceName(string(name)) {
			keys[name] = true
		}
	}

	out := emptyAmounts()
	for name := range keys {
		var sum int64
		for i := range pod.Spec.Containers {
			sum += containerRequest(pod.Spec.Containers[i].Resources, name)
		}
		var maxInit int64
		for i := range pod.Spec.InitContainers {
			if value := containerRequest(pod.Spec.InitContainers[i].Resources, name); value > maxInit {
				maxInit = value
			}
		}
		if maxInit > sum {
			sum = maxInit
		}
		if overhead, ok := pod.Spec.Overhead[name]; ok {
			sum += quantityValue(name, overhead)
		}
		switch {
		case name == corev1.ResourceCPU:
			out.CPU = sum
		case name == corev1.ResourceMemory:
			out.Memory = sum
		case sum > 0:
			out.Accelerators[string(name)] = sum
		}
	}
	if len(out.Accelerators) == 0 {
		out.Accelerators = nil
	}
	return out
}

func podIsFinished(pod *corev1.Pod) bool {
	return pod.Status.Phase == corev1.PodSucceeded || pod.Status.Phase == corev1.PodFailed
}

func podIsReady(pod *corev1.Pod) bool {
	for _, condition := range pod.Status.Conditions {
		if condition.Type == corev1.PodReady && condition.Status == corev1.ConditionTrue {
			return true
		}
	}
	return false
}

// workloadOwner attributes a pod to a KServe model through the labels KServe
// puts on its pods: InferenceService pods carry
// serving.kserve.io/inferenceservice, LLMInferenceService pods carry
// app.kubernetes.io/part-of=llminferenceservice and app.kubernetes.io/name.
func workloadOwner(pod *corev1.Pod) (kind, name string) {
	if value := pod.Labels[inferenceServiceLabel]; value != "" {
		return "InferenceService", value
	}
	if pod.Labels[appPartOfLabel] == llmInferenceServiceValue {
		if value := pod.Labels[appNameLabel]; value != "" {
			return "LLMInferenceService", value
		}
	}
	return "", ""
}

// buildAllocations is a pure function over nodes, pods and quotas so the
// aggregation rules can be unit tested with fixtures.
func buildAllocations(nodes []corev1.Node, pods []corev1.Pod, quotas []corev1.ResourceQuota) AllocationsResponse {
	resp := AllocationsResponse{
		Capacity: CapacitySummary{
			Accelerators: map[string]int64{},
			Nodes:        make([]NodeAllocation, 0, len(nodes)),
		},
		Allocated:  emptyAmounts(),
		Namespaces: []NamespaceAllocation{},
		Workloads:  []WorkloadAllocation{},
		Quotas:     make([]QuotaReport, 0, len(quotas)),
	}
	if len(resp.Capacity.Accelerators) == 0 {
		resp.Capacity.Accelerators = nil
	}

	for i := range nodes {
		node := &nodes[i]
		entry := NodeAllocation{Name: node.Name}
		accelerators := map[string]int64{}
		for name, quantity := range node.Status.Allocatable {
			switch {
			case name == corev1.ResourceCPU:
				entry.CPU = quantity.MilliValue()
			case name == corev1.ResourceMemory:
				entry.Memory = quantity.Value()
			case isExtendedResourceName(string(name)):
				accelerators[string(name)] = quantity.Value()
			}
		}
		if len(accelerators) > 0 {
			entry.Accelerators = accelerators
			if resp.Capacity.Accelerators == nil {
				resp.Capacity.Accelerators = map[string]int64{}
			}
			for name, value := range accelerators {
				resp.Capacity.Accelerators[name] += value
			}
		}
		resp.Capacity.CPU += entry.CPU
		resp.Capacity.Memory += entry.Memory
		resp.Capacity.Nodes = append(resp.Capacity.Nodes, entry)
	}
	sort.Slice(resp.Capacity.Nodes, func(i, j int) bool {
		return resp.Capacity.Nodes[i].Name < resp.Capacity.Nodes[j].Name
	})

	type ownerKey struct{ namespace, kind, name string }
	namespaces := map[string]*ResourceAmounts{}
	workloads := map[ownerKey]*WorkloadAllocation{}

	for i := range pods {
		pod := &pods[i]
		if podIsFinished(pod) {
			continue
		}
		requests := podRequests(pod)
		addAmounts(&resp.Allocated, requests)

		ns := namespaces[pod.Namespace]
		if ns == nil {
			ns = &ResourceAmounts{Accelerators: map[string]int64{}}
			namespaces[pod.Namespace] = ns
		}
		addAmounts(ns, requests)

		kind, owner := workloadOwner(pod)
		if kind == "" {
			continue
		}
		key := ownerKey{namespace: pod.Namespace, kind: kind, name: owner}
		workload := workloads[key]
		if workload == nil {
			workload = &WorkloadAllocation{
				Kind:      kind,
				Namespace: pod.Namespace,
				Name:      owner,
				Requests:  emptyAmounts(),
			}
			workloads[key] = workload
		}
		addAmounts(&workload.Requests, requests)
		workload.Pods++
		if podIsReady(pod) {
			workload.ReadyPods++
		}
	}
	if len(resp.Allocated.Accelerators) == 0 {
		resp.Allocated.Accelerators = nil
	}

	for namespace, amounts := range namespaces {
		if len(amounts.Accelerators) == 0 {
			amounts.Accelerators = nil
		}
		resp.Namespaces = append(resp.Namespaces, NamespaceAllocation{Namespace: namespace, Allocated: *amounts})
	}
	sort.Slice(resp.Namespaces, func(i, j int) bool {
		return resp.Namespaces[i].Namespace < resp.Namespaces[j].Namespace
	})

	for _, workload := range workloads {
		if len(workload.Requests.Accelerators) == 0 {
			workload.Requests.Accelerators = nil
		}
		resp.Workloads = append(resp.Workloads, *workload)
	}
	sort.Slice(resp.Workloads, func(i, j int) bool {
		a, b := resp.Workloads[i], resp.Workloads[j]
		if a.Namespace != b.Namespace {
			return a.Namespace < b.Namespace
		}
		if a.Kind != b.Kind {
			return a.Kind < b.Kind
		}
		return a.Name < b.Name
	})

	for i := range quotas {
		quota := &quotas[i]
		resp.Quotas = append(resp.Quotas, QuotaReport{
			Namespace: quota.Namespace,
			Name:      quota.Name,
			Hard:      resourceListToStrings(quota.Spec.Hard),
			Used:      resourceListToStrings(quota.Status.Used),
		})
	}
	sort.Slice(resp.Quotas, func(i, j int) bool {
		a, b := resp.Quotas[i], resp.Quotas[j]
		if a.Namespace != b.Namespace {
			return a.Namespace < b.Namespace
		}
		return a.Name < b.Name
	})

	return resp
}

// handleAllocations reports the cluster's allocatable capacity and the
// resources requested by pods, aggregated per namespace, per KServe model and
// in total. "Allocated" means requested resources, which is what the scheduler
// reserves; live usage is not required.
func (s *Server) handleAllocations(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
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
	managedPods := make([]corev1.Pod, 0, len(pods.Items))
	for i := range pods.Items {
		if podManagedByKServe(&pods.Items[i]) {
			managedPods = append(managedPods, pods.Items[i])
		}
	}
	// Quotas are optional information: a user who may list pods but not
	// ResourceQuotas still gets the allocations, simply without quotas.
	quotas, err := uc.Typed.CoreV1().ResourceQuotas("").List(ctx, metav1.ListOptions{})
	if err != nil {
		quotas = &corev1.ResourceQuotaList{}
	}
	writeJSON(w, http.StatusOK, buildAllocations(nodes.Items, managedPods, quotas.Items))
}
