// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strings"

	corev1 "k8s.io/api/core/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

type resourceHealthSummary struct {
	Kind     string `json:"kind"`
	Total    int    `json:"total"`
	Ready    int    `json:"ready"`
	NotReady int    `json:"notReady"`
	Unknown  int    `json:"unknown"`
}

type nameCount struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

type workloadSummary struct {
	Total    int         `json:"total"`
	Ready    int         `json:"ready"`
	Unready  int         `json:"unready"`
	Restarts int         `json:"restarts"`
	Phases   []nameCount `json:"phases"`
}

type eventSummary struct {
	Total    int         `json:"total"`
	Warnings int         `json:"warnings"`
	Types    []nameCount `json:"types"`
	Reasons  []nameCount `json:"reasons"`
}

type recentEvent struct {
	Type      string `json:"type"`
	Reason    string `json:"reason"`
	Message   string `json:"message"`
	Kind      string `json:"kind"`
	Name      string `json:"name"`
	Timestamp string `json:"timestamp,omitempty"`
}

type cacheSummary struct {
	Installed       bool `json:"installed"`
	Caches          int  `json:"caches"`
	ReadyCaches     int  `json:"readyCaches"`
	NamespaceCaches int  `json:"namespaceCaches"`
	Nodes           int  `json:"nodes"`
	NodesWithModels int  `json:"nodesWithModels"`
}

type quotaUsage struct {
	Namespace string  `json:"namespace"`
	Name      string  `json:"name"`
	Resource  string  `json:"resource"`
	Used      string  `json:"used"`
	Hard      string  `json:"hard"`
	Percent   float64 `json:"percent"`
}

type insight struct {
	ID       string `json:"id"`
	Severity string `json:"severity"`
	Title    string `json:"title"`
	Detail   string `json:"detail"`
}

type dashboardOverview struct {
	Namespace      string                  `json:"namespace,omitempty"`
	ResourceHealth []resourceHealthSummary `json:"resourceHealth"`
	Workloads      workloadSummary         `json:"workloads"`
	Events         eventSummary            `json:"events"`
	Cache          cacheSummary            `json:"cache"`
	Quotas         []quotaUsage            `json:"quotas"`
	Insights       []insight               `json:"insights"`
	RecentEvents   []recentEvent           `json:"recentEvents"`
}

type dashboardResourceKind struct {
	group, version, resource, kind string
	namespaced                     bool
}

var dashboardResourceKinds = []dashboardResourceKind{
	{"serving.kserve.io", "v1beta1", "inferenceservices", "InferenceService", true},
	{"serving.kserve.io", "v1alpha2", "llminferenceservices", "LLMInferenceService", true},
	{"serving.kserve.io", "v1alpha2", "llminferenceserviceconfigs", "LLMInferenceServiceConfig", true},
	{"serving.kserve.io", "v1alpha1", "inferencegraphs", "InferenceGraph", true},
	{"serving.kserve.io", "v1alpha1", "trainedmodels", "TrainedModel", true},
	{"serving.kserve.io", "v1alpha1", "servingruntimes", "ServingRuntime", true},
	{"serving.kserve.io", "v1alpha1", "clusterservingruntimes", "ClusterServingRuntime", false},
	{"serving.kserve.io", "v1alpha1", "clusterstoragecontainers", "ClusterStorageContainer", false},
	{"serving.kserve.io", "v1alpha1", "localmodelcaches", "LocalModelCache", false},
	{"serving.kserve.io", "v1alpha1", "localmodelnamespacecaches", "LocalModelNamespaceCache", true},
	{"serving.kserve.io", "v1alpha1", "localmodelnodegroups", "LocalModelNodeGroup", false},
	{"serving.kserve.io", "v1alpha1", "localmodelnodes", "LocalModelNode", false},
	{"serving.kserve.io", "v1alpha1", "kernelcaches", "KernelCache", true},
	{"serving.kserve.io", "v1alpha1", "kernelcachecaptures", "KernelCacheCapture", true},
	{"serving.kserve.io", "v1alpha1", "kernelcachenodegroups", "KernelCacheNodeGroup", false},
	{"serving.kserve.io", "v1alpha1", "kernelcachenodes", "KernelCacheNode", false},
}

// podManagedByKServe reports whether a pod was created by a KServe workload.
// Unrelated cluster pods must not appear in the KServe dashboard.
func podManagedByKServe(pod *corev1.Pod) bool {
	labels := pod.Labels
	if labels == nil {
		return false
	}
	return labels[inferenceServiceLabel] != "" ||
		labels["serving.kserve.io/inferencegraph"] != "" ||
		labels[appPartOfLabel] == llmInferenceServiceValue ||
		labels["kserve.io/component"] == "workload"
}

// handleDashboardOverview aggregates resource health, workload phases, event
// and cache statistics for the dashboard. Each source is optional: a kind or
// list the user may not read is skipped and the rest still renders.
func (s *Server) handleDashboardOverview(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	ctx := r.Context()
	namespace := strings.TrimSpace(r.URL.Query().Get("namespace"))
	resources := map[string][]unstructured.Unstructured{}
	for _, kind := range dashboardResourceKinds {
		gvr := schema.GroupVersionResource{Group: kind.group, Version: kind.version, Resource: kind.resource}
		var (
			list *unstructured.UnstructuredList
			err  error
		)
		if kind.namespaced && namespace != "" {
			list, err = uc.Dynamic.Resource(gvr).Namespace(namespace).List(ctx, metav1.ListOptions{})
		} else {
			list, err = uc.Dynamic.Resource(gvr).List(ctx, metav1.ListOptions{})
		}
		if err != nil {
			continue
		}
		resources[kind.kind] = list.Items
	}

	var pods []corev1.Pod
	if list, err := uc.Typed.CoreV1().Pods(namespace).List(ctx, metav1.ListOptions{}); err == nil {
		pods = list.Items
	}
	var events []corev1.Event
	if list, err := uc.Typed.CoreV1().Events(namespace).List(ctx, metav1.ListOptions{}); err == nil {
		events = list.Items
	}
	var quotas []corev1.ResourceQuota
	if list, err := uc.Typed.CoreV1().ResourceQuotas(namespace).List(ctx, metav1.ListOptions{}); err == nil {
		quotas = list.Items
	}
	cacheInstalled := hasResource(ctx, uc, "serving.kserve.io/v1alpha1", "localmodelcaches")
	overview := buildDashboardOverview(namespace, resources, pods, events, quotas, cacheInstalled)
	writeJSON(w, http.StatusOK, overview)
}

func buildDashboardOverview(
	namespace string,
	resources map[string][]unstructured.Unstructured,
	pods []corev1.Pod,
	events []corev1.Event,
	quotas []corev1.ResourceQuota,
	cacheInstalled bool,
) dashboardOverview {
	out := dashboardOverview{
		Namespace:      namespace,
		ResourceHealth: []resourceHealthSummary{},
		Quotas:         []quotaUsage{},
		Insights:       []insight{},
		RecentEvents:   []recentEvent{},
	}
	modelTotal := 0
	modelNotReady := 0
	for _, kind := range dashboardResourceKinds {
		items, ok := resources[kind.kind]
		if !ok {
			continue
		}
		summary := resourceHealthSummary{Kind: kind.kind, Total: len(items)}
		for i := range items {
			switch unstructuredReadiness(&items[i]) {
			case "ready":
				summary.Ready++
			case "not-ready":
				summary.NotReady++
			default:
				summary.Unknown++
			}
		}
		out.ResourceHealth = append(out.ResourceHealth, summary)
		if kind.kind == "InferenceService" || kind.kind == "LLMInferenceService" ||
			kind.kind == "InferenceGraph" || kind.kind == "TrainedModel" {
			modelTotal += summary.Total
			modelNotReady += summary.NotReady
		}
		if kind.kind == "LocalModelCache" && cacheInstalled {
			out.Cache.Caches = len(items)
			out.Cache.ReadyCaches = summary.Ready
		}
		if kind.kind == "LocalModelNamespaceCache" && cacheInstalled {
			out.Cache.NamespaceCaches = len(items)
		}
	}
	out.Cache.Installed = cacheInstalled

	// Workload phases and restarts: only KServe-managed pods.
	managedPods := make([]*corev1.Pod, 0, len(pods))
	podNames := map[string]bool{}
	for i := range pods {
		if podManagedByKServe(&pods[i]) {
			managedPods = append(managedPods, &pods[i])
			podNames[pods[i].Name] = true
		}
	}
	phaseCounts := map[string]int{}
	for _, pod := range managedPods {
		phase := string(pod.Status.Phase)
		if phase == "" {
			phase = "Unknown"
		}
		phaseCounts[phase]++
		out.Workloads.Total++
		if podIsReady(pod) {
			out.Workloads.Ready++
		} else {
			out.Workloads.Unready++
		}
		for _, status := range pod.Status.ContainerStatuses {
			out.Workloads.Restarts += int(status.RestartCount)
		}
	}
	for _, phase := range []string{"Running", "Pending", "Succeeded", "Failed", "Unknown"} {
		if count := phaseCounts[phase]; count > 0 {
			out.Workloads.Phases = append(out.Workloads.Phases, nameCount{Name: phase, Count: count})
			delete(phaseCounts, phase)
		}
	}
	for phase, count := range phaseCounts {
		out.Workloads.Phases = append(out.Workloads.Phases, nameCount{Name: phase, Count: count})
	}

	// Events by type and reason: only events about KServe resources or their
	// managed pods.
	resourceNames := map[string]map[string]bool{}
	for kind, items := range resources {
		names := map[string]bool{}
		for i := range items {
			names[items[i].GetName()] = true
		}
		resourceNames[kind] = names
	}
	typeCounts := map[string]int{}
	reasonCounts := map[string]int{}
	recent := make([]recentEvent, 0)
	for i := range events {
		event := &events[i]
		if !eventAboutKServe(event, resourceNames, podNames) {
			continue
		}
		eventType := event.Type
		if eventType == "" {
			eventType = "Normal"
		}
		typeCounts[eventType]++
		if event.Reason != "" {
			reasonCounts[event.Reason]++
		}
		out.Events.Total++
		if eventType == "Warning" {
			out.Events.Warnings++
		}
		timestamp := eventTimestamp(event)
		recent = append(recent, recentEvent{
			Type: eventType, Reason: event.Reason, Message: event.Message,
			Kind: event.InvolvedObject.Kind, Name: event.InvolvedObject.Name, Timestamp: timestamp,
		})
	}
	out.Events.Types = sortedNameCounts(typeCounts, 0)
	out.Events.Reasons = sortedNameCounts(reasonCounts, 6)
	sort.SliceStable(recent, func(i, j int) bool {
		return recent[i].Timestamp > recent[j].Timestamp
	})
	if len(recent) > 6 {
		recent = recent[:6]
	}
	out.RecentEvents = recent

	// Quota utilisation for CPU, memory and pods.
	for i := range quotas {
		quota := &quotas[i]
		for _, resourceName := range []corev1.ResourceName{corev1.ResourceCPU, corev1.ResourceMemory, corev1.ResourcePods} {
			hard, ok := quota.Spec.Hard[resourceName]
			if !ok {
				continue
			}
			used := quota.Status.Used[resourceName]
			percent := 0.0
			if hard.MilliValue() > 0 {
				percent = float64(used.MilliValue()) / float64(hard.MilliValue()) * 100
			}
			out.Quotas = append(out.Quotas, quotaUsage{
				Namespace: quota.Namespace, Name: quota.Name, Resource: string(resourceName),
				Used: used.String(), Hard: hard.String(), Percent: roundOne(percent),
			})
		}
	}
	sort.SliceStable(out.Quotas, func(i, j int) bool {
		if out.Quotas[i].Percent != out.Quotas[j].Percent {
			return out.Quotas[i].Percent > out.Quotas[j].Percent
		}
		if out.Quotas[i].Namespace != out.Quotas[j].Namespace {
			return out.Quotas[i].Namespace < out.Quotas[j].Namespace
		}
		if out.Quotas[i].Name != out.Quotas[j].Name {
			return out.Quotas[i].Name < out.Quotas[j].Name
		}
		return out.Quotas[i].Resource < out.Quotas[j].Resource
	})
	out.Cache.Nodes = len(resources["LocalModelNode"])
	for i := range resources["LocalModelNode"] {
		localModels, found, _ := unstructured.NestedSlice(resources["LocalModelNode"][i].Object, "spec", "localModels")
		if found && len(localModels) > 0 {
			out.Cache.NodesWithModels++
		}
	}

	// Actionable insights.
	if modelTotal == 0 {
		out.Insights = append(out.Insights, insight{
			ID: "no-models", Severity: "info", Title: "No model services yet",
			Detail: "Create an InferenceService or LLMInferenceService to start serving models.",
		})
	} else if modelNotReady > 0 {
		out.Insights = append(out.Insights, insight{
			ID: "models-not-ready", Severity: "warning", Title: "Some model services are not ready",
			Detail: fmt.Sprintf("%d of %d model services report Ready=False. Check their events and pods.", modelNotReady, modelTotal),
		})
	} else {
		out.Insights = append(out.Insights, insight{
			ID: "models-ready", Severity: "success", Title: "All model services are ready",
			Detail: fmt.Sprintf("%d model service(s) report Ready=True.", modelTotal),
		})
	}
	failedPods := phaseCounts["Failed"] + phaseCounts["Pending"]
	if out.Workloads.Total > 0 && (out.Workloads.Unready > 0 || out.Workloads.Restarts > 0) {
		out.Insights = append(out.Insights, insight{
			ID: "workload-health", Severity: "warning", Title: "Workloads need attention",
			Detail: fmt.Sprintf("%d of %d pods are not ready (%d pending or failed), with %d container restarts.", out.Workloads.Unready, out.Workloads.Total, failedPods, out.Workloads.Restarts),
		})
	} else if out.Workloads.Total > 0 {
		out.Insights = append(out.Insights, insight{
			ID: "workload-health", Severity: "success", Title: "Workloads are healthy",
			Detail: fmt.Sprintf("All %d pods are ready.", out.Workloads.Total),
		})
	}
	if out.Events.Warnings > 0 {
		top := ""
		for _, reason := range out.Events.Reasons {
			if reason.Name != "" {
				top = reason.Name
				break
			}
		}
		detail := fmt.Sprintf("%d warning event(s) in this scope", out.Events.Warnings)
		if top != "" {
			detail += "; most frequent reason: " + top
		}
		out.Insights = append(out.Insights, insight{
			ID: "warning-events", Severity: "warning", Title: "Recent warning events", Detail: detail + ".",
		})
	}
	for _, quota := range out.Quotas {
		if quota.Percent >= 90 {
			out.Insights = append(out.Insights, insight{
				ID:       "quota-" + quota.Namespace + "-" + quota.Name + "-" + quota.Resource,
				Severity: "warning", Title: "Quota is nearly exhausted",
				Detail: fmt.Sprintf("%s/%s %s is at %.0f%% (%s of %s).", quota.Namespace, quota.Name, quota.Resource, quota.Percent, quota.Used, quota.Hard),
			})
		}
	}
	if cacheInstalled {
		if out.Cache.Caches > 0 && out.Cache.ReadyCaches < out.Cache.Caches {
			out.Insights = append(out.Insights, insight{
				ID: "cache-not-ready", Severity: "warning", Title: "Some local model caches are not ready",
				Detail: fmt.Sprintf("%d of %d LocalModelCaches are ready. Check the model cache page for download details.", out.Cache.ReadyCaches, out.Cache.Caches),
			})
		}
	} else {
		out.Insights = append(out.Insights, insight{
			ID: "cache-not-installed", Severity: "info", Title: "Local model cache is not installed",
			Detail: "Install the KServe LocalModel addon to cache models on nodes and speed up cold starts.",
		})
	}
	sort.SliceStable(out.Insights, func(i, j int) bool {
		rank := func(severity string) int {
			switch severity {
			case "warning":
				return 0
			case "success":
				return 1
			default:
				return 2
			}
		}
		return rank(out.Insights[i].Severity) < rank(out.Insights[j].Severity)
	})
	return out
}

func eventTimestamp(event *corev1.Event) string {
	switch {
	case !event.LastTimestamp.IsZero():
		return event.LastTimestamp.UTC().Format("2006-01-02T15:04:05Z07:00")
	case !event.EventTime.IsZero():
		return event.EventTime.UTC().Format("2006-01-02T15:04:05Z07:00")
	case !event.CreationTimestamp.IsZero():
		return event.CreationTimestamp.UTC().Format("2006-01-02T15:04:05Z07:00")
	default:
		return ""
	}
}

func eventAboutKServe(event *corev1.Event, resourceNames map[string]map[string]bool, podNames map[string]bool) bool {
	kind := event.InvolvedObject.Kind
	name := event.InvolvedObject.Name
	if kind == "Pod" {
		return podNames[name]
	}
	names, ok := resourceNames[kind]
	if !ok {
		return false
	}
	return names[name]
}

func unstructuredReadiness(obj *unstructured.Unstructured) string {
	conditions, _, _ := unstructured.NestedSlice(obj.Object, "status", "conditions")
	for _, raw := range conditions {
		condition, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		if condition["type"] != "Ready" {
			continue
		}
		switch condition["status"] {
		case "True":
			return "ready"
		case "False":
			return "not-ready"
		}
	}
	return "unknown"
}

func sortedNameCounts(counts map[string]int, limit int) []nameCount {
	out := make([]nameCount, 0, len(counts))
	for name, count := range counts {
		out = append(out, nameCount{Name: name, Count: count})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Name < out[j].Name
	})
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out
}

func roundOne(value float64) float64 {
	if value < 0 {
		value = 0
	}
	return float64(int64(value*10+0.5)) / 10
}

var _ = apierrors.IsNotFound
var _ = context.Background
