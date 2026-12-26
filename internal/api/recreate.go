// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

type recreateWorkloadRef struct {
	Group    string `json:"group"`
	Version  string `json:"version"`
	Resource string `json:"resource"`
	Name     string `json:"name"`
}

type recreateWorkloadsRequest struct {
	Object    map[string]any        `json:"object"`
	Workloads []recreateWorkloadRef `json:"workloads,omitempty"`
}

type recreatedWorkload struct {
	Group     string `json:"group"`
	Version   string `json:"version"`
	Resource  string `json:"resource"`
	Kind      string `json:"kind"`
	Namespace string `json:"namespace"`
	Name      string `json:"name"`
}

type recreateWorkloadsResponse struct {
	Object   map[string]any      `json:"object"`
	Deleted  []recreatedWorkload `json:"deleted"`
	Warnings []string            `json:"warnings,omitempty"`
}

type workloadTarget struct {
	ref  recreateWorkloadRef
	gvr  schema.GroupVersionResource
	kind string
}

type requestError struct {
	status  int
	message string
}

func (e *requestError) Error() string { return e.message }

var allowedRecreateWorkloads = []workloadTarget{
	{
		ref:  recreateWorkloadRef{Group: "apps", Version: "v1", Resource: "deployments"},
		gvr:  schema.GroupVersionResource{Group: "apps", Version: "v1", Resource: "deployments"},
		kind: "Deployment",
	},
	{
		ref:  recreateWorkloadRef{Group: "apps", Version: "v1", Resource: "statefulsets"},
		gvr:  schema.GroupVersionResource{Group: "apps", Version: "v1", Resource: "statefulsets"},
		kind: "StatefulSet",
	},
	{
		ref:  recreateWorkloadRef{Group: "leaderworkerset.x-k8s.io", Version: "v1", Resource: "leaderworkersets"},
		gvr:  schema.GroupVersionResource{Group: "leaderworkerset.x-k8s.io", Version: "v1", Resource: "leaderworkersets"},
		kind: "LeaderWorkerSet",
	},
}

func findAllowedWorkload(group, version, resource string) (workloadTarget, bool) {
	for _, candidate := range allowedRecreateWorkloads {
		if candidate.gvr.Group == group && candidate.gvr.Version == version && candidate.gvr.Resource == resource {
			return candidate, true
		}
	}
	return workloadTarget{}, false
}

// isWorkloadOwnedByTarget verifies that a candidate workload belongs to the
// edited object: either an ownerReference points at its UID, or it carries the
// KServe labels for that object's kind and name.
func isWorkloadOwnedByTarget(target *unstructured.Unstructured, candidate *unstructured.Unstructured) bool {
	uid := string(target.GetUID())
	for _, ref := range candidate.GetOwnerReferences() {
		if uid != "" && string(ref.UID) == uid {
			return true
		}
	}
	name := target.GetName()
	switch target.GetKind() {
	case "InferenceService":
		return candidate.GetLabels()["serving.kserve.io/inferenceservice"] == name
	case "InferenceGraph":
		return candidate.GetLabels()["serving.kserve.io/inferencegraph"] == name
	case "LLMInferenceService":
		labels := candidate.GetLabels()
		return labels["app.kubernetes.io/part-of"] == "llminferenceservice" &&
			labels["app.kubernetes.io/name"] == name
	default:
		return false
	}
}

// handleRecreateWorkloads applies an edit to a resource and then deletes the
// controller-owned workloads that must be recreated because their immutable
// fields changed (for example a Deployment selector when the topology of an
// LLMInferenceService changes). The user's token is used for every request.
func (s *Server) handleRecreateWorkloads(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	var req recreateWorkloadsRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	if err := decoder.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid recreate-workloads request: "+err.Error())
		return
	}
	if len(req.Object) == 0 {
		writeError(w, http.StatusBadRequest, "object is required")
		return
	}

	gvr := gvrFromPath(r)
	ns := pathNamespace(r)
	name := r.PathValue("name")
	if ns == "" {
		writeError(w, http.StatusBadRequest, "recreate-workloads is only available for namespaced resources")
		return
	}

	obj := &unstructured.Unstructured{Object: req.Object}
	if obj.GetName() != name {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("metadata.name %q does not match the path name %q", obj.GetName(), name))
		return
	}
	if bodyNS := obj.GetNamespace(); bodyNS != "" && bodyNS != ns {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("metadata.namespace %q does not match the path namespace %q", bodyNS, ns))
		return
	}
	obj.SetNamespace(ns)

	ctx := r.Context()
	ri := dynamicResource(uc, gvr, ns)
	target, err := ri.Get(ctx, name, metav1.GetOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}
	if obj.GetKind() == "" {
		obj.SetKind(target.GetKind())
	}
	if obj.GetAPIVersion() == "" {
		obj.SetAPIVersion(target.GetAPIVersion())
	}

	// Dry-run the edit first with strict field validation so validation
	// errors are returned before any workload is touched.
	if _, err := ri.Update(ctx, obj, metav1.UpdateOptions{
		DryRun:          []string{metav1.DryRunAll},
		FieldValidation: metav1.FieldValidationStrict,
	}); err != nil {
		writeKubeError(w, err)
		return
	}

	// Resolve and verify the workloads before changing anything.
	workloads, warnings, err := resolveRecreateWorkloads(ctx, uc, target, ns, req.Workloads)
	if err != nil {
		var reqErr *requestError
		if errors.As(err, &reqErr) {
			writeError(w, reqErr.status, reqErr.message)
			return
		}
		writeKubeError(w, err)
		return
	}

	updated, err := ri.Update(ctx, obj, metav1.UpdateOptions{FieldValidation: metav1.FieldValidationStrict})
	if err != nil {
		writeKubeError(w, err)
		return
	}

	deleted, deleteWarnings := deleteOwnedWorkloads(ctx, uc.Dynamic, target, ns, workloads)
	warnings = append(warnings, deleteWarnings...)
	writeJSON(w, http.StatusOK, recreateWorkloadsResponse{
		Object:   updated.Object,
		Deleted:  deleted,
		Warnings: warnings,
	})
}

func resolveRecreateWorkloads(
	ctx context.Context,
	uc *auth.UserClients,
	target *unstructured.Unstructured,
	namespace string,
	explicit []recreateWorkloadRef,
) ([]workloadTarget, []string, error) {
	workloads := make([]workloadTarget, 0)
	seen := map[string]bool{}
	add := func(w workloadTarget) {
		key := w.gvr.Group + "/" + w.gvr.Version + "/" + w.gvr.Resource + "/" + w.ref.Name
		if seen[key] {
			return
		}
		seen[key] = true
		workloads = append(workloads, w)
	}

	if len(explicit) > 0 {
		for _, requested := range explicit {
			group := requested.Group
			if group == "core" {
				group = ""
			}
			if requested.Name == "" {
				return nil, nil, &requestError{status: http.StatusBadRequest, message: "every workload needs a name"}
			}
			allowed, ok := findAllowedWorkload(group, requested.Version, requested.Resource)
			if !ok {
				return nil, nil, &requestError{
					status:  http.StatusBadRequest,
					message: fmt.Sprintf("recreating %s/%s %s is not allowed", group, requested.Version, requested.Resource),
				}
			}
			candidate, err := uc.Dynamic.Resource(allowed.gvr).Namespace(namespace).Get(ctx, requested.Name, metav1.GetOptions{})
			if err != nil {
				if apierrors.IsNotFound(err) {
					continue
				}
				return nil, nil, err
			}
			if !isWorkloadOwnedByTarget(target, candidate) {
				return nil, nil, &requestError{
					status:  http.StatusConflict,
					message: fmt.Sprintf("%s %q is not owned by %s %q", allowed.kind, requested.Name, target.GetKind(), target.GetName()),
				}
			}
			allowed.ref.Name = requested.Name
			add(allowed)
		}
		return workloads, nil, nil
	}

	warnings := make([]string, 0)
	for _, allowed := range allowedRecreateWorkloads {
		list, err := uc.Dynamic.Resource(allowed.gvr).Namespace(namespace).List(ctx, metav1.ListOptions{})
		if err != nil {
			if apierrors.IsNotFound(err) {
				continue
			}
			return nil, nil, err
		}
		for i := range list.Items {
			item := &list.Items[i]
			if !isWorkloadOwnedByTarget(target, item) {
				continue
			}
			allowed.ref.Name = item.GetName()
			add(allowed)
		}
	}
	sort.Slice(workloads, func(i, j int) bool {
		left := workloadKey(workloads[i])
		right := workloadKey(workloads[j])
		return left < right
	})
	return workloads, warnings, nil
}

func workloadKey(w workloadTarget) string {
	return w.gvr.Group + "/" + w.gvr.Version + "/" + w.gvr.Resource + "/" + w.ref.Name
}

// deleteOwnedWorkloads deletes the verified workloads in background mode and
// returns the ones deleted plus a warning for every failure so the caller can
// report a partial migration honestly.
func deleteOwnedWorkloads(
	ctx context.Context,
	dynamicClient dynamic.Interface,
	target *unstructured.Unstructured,
	namespace string,
	workloads []workloadTarget,
) ([]recreatedWorkload, []string) {
	deleted := make([]recreatedWorkload, 0, len(workloads))
	warnings := make([]string, 0)
	propagation := metav1.DeletePropagationBackground
	for _, workload := range workloads {
		candidate, err := dynamicClient.Resource(workload.gvr).Namespace(namespace).Get(ctx, workload.ref.Name, metav1.GetOptions{})
		if err != nil {
			if apierrors.IsNotFound(err) {
				continue
			}
			warnings = append(warnings, fmt.Sprintf("could not verify %s %q before deleting: %v", workload.kind, workload.ref.Name, err))
			continue
		}
		if !isWorkloadOwnedByTarget(target, candidate) {
			warnings = append(warnings, fmt.Sprintf("skipped %s %q: it is not owned by %s %q", workload.kind, workload.ref.Name, target.GetKind(), target.GetName()))
			continue
		}
		if err := dynamicClient.Resource(workload.gvr).Namespace(namespace).Delete(ctx, workload.ref.Name, metav1.DeleteOptions{
			PropagationPolicy: &propagation,
		}); err != nil {
			if apierrors.IsNotFound(err) {
				continue
			}
			warnings = append(warnings, fmt.Sprintf("could not delete %s %q: %v", workload.kind, workload.ref.Name, err))
			continue
		}
		deleted = append(deleted, recreatedWorkload{
			Group:     workload.gvr.Group,
			Version:   workload.gvr.Version,
			Resource:  workload.gvr.Resource,
			Kind:      workload.kind,
			Namespace: namespace,
			Name:      workload.ref.Name,
		})
	}
	if len(warnings) == 0 {
		warnings = nil
	}
	return deleted, warnings
}
