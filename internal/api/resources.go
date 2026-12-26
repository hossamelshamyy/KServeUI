// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// This file implements the generic resource API: list, get, create, replace,
// patch and delete for any resource the logged-in user can access. Every call
// is made with the user's token, so Kubernetes RBAC and admission (including
// CRD validation and KServe webhooks) apply unchanged.

package api

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/apimachinery/pkg/types"
	"k8s.io/client-go/dynamic"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

const (
	patchTypeMerge     = "application/merge-patch+json"
	patchTypeStrategic = "application/strategic-merge-patch+json"
	patchTypeJSONPatch = "application/json-patch+json"
	patchTypeApply     = "application/apply-patch+yaml"
)

func (s *Server) handleList(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	q := r.URL.Query()
	gvr := gvrFromPath(r)
	opts := metav1.ListOptions{
		LabelSelector: q.Get("labelSelector"),
		FieldSelector: q.Get("fieldSelector"),
	}
	ns := q.Get("namespace")

	var (
		list *unstructured.UnstructuredList
		err  error
	)
	if ns == "" {
		list, err = uc.Dynamic.Resource(gvr).List(r.Context(), opts)
	} else {
		list, err = uc.Dynamic.Resource(gvr).Namespace(ns).List(r.Context(), opts)
	}
	if err != nil {
		writeKubeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, listToMap(list))
}

func (s *Server) handleGet(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	gvr := gvrFromPath(r)
	ns := pathNamespace(r)
	name := r.PathValue("name")

	ri := dynamicResource(uc, gvr, ns)
	obj, err := ri.Get(r.Context(), name, metav1.GetOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, obj.Object)
}

func (s *Server) handleCreate(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	obj, ok := readObject(w, r)
	if !ok {
		return
	}
	gvr := gvrFromPath(r)

	ns := r.URL.Query().Get("namespace")
	bodyNS := obj.GetNamespace()
	switch {
	case ns == "":
		ns = bodyNS
	case bodyNS != "" && bodyNS != ns:
		writeError(w, http.StatusBadRequest, "metadata.namespace in the body does not match the namespace query parameter")
		return
	}
	if ns != "" {
		obj.SetNamespace(ns)
	}

	dryRun, fieldValidation := writeOptions(r)
	opts := metav1.CreateOptions{DryRun: dryRun, FieldValidation: fieldValidation}

	ri := dynamicResource(uc, gvr, ns)
	created, err := ri.Create(r.Context(), obj, opts)
	if err != nil {
		writeKubeError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, created.Object)
}

func (s *Server) handleReplace(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	obj, ok := readObject(w, r)
	if !ok {
		return
	}
	gvr := gvrFromPath(r)
	ns := pathNamespace(r)
	name := r.PathValue("name")

	if obj.GetName() != name {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("metadata.name %q does not match the path name %q", obj.GetName(), name))
		return
	}
	if bodyNS := obj.GetNamespace(); bodyNS != "" && bodyNS != ns {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("metadata.namespace %q does not match the path namespace %q", bodyNS, ns))
		return
	}
	if ns != "" {
		obj.SetNamespace(ns)
	}

	dryRun, fieldValidation := writeOptions(r)
	opts := metav1.UpdateOptions{DryRun: dryRun, FieldValidation: fieldValidation}

	ri := dynamicResource(uc, gvr, ns)
	updated, err := ri.Update(r.Context(), obj, opts)
	if err != nil {
		writeKubeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated.Object)
}

func (s *Server) handlePatch(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	contentType := r.Header.Get("Content-Type")
	if i := strings.Index(contentType, ";"); i >= 0 {
		contentType = strings.TrimSpace(contentType[:i])
	}
	switch contentType {
	case patchTypeMerge, patchTypeStrategic, patchTypeJSONPatch, patchTypeApply:
	default:
		writeError(w, http.StatusUnsupportedMediaType,
			"Content-Type must be application/merge-patch+json, application/strategic-merge-patch+json, application/json-patch+json or application/apply-patch+yaml")
		return
	}

	body, err := readBody(w, r)
	if err != nil {
		writeBodyReadError(w, err)
		return
	}

	gvr := gvrFromPath(r)
	ns := pathNamespace(r)
	name := r.PathValue("name")
	dryRun, fieldValidation := writeOptions(r)

	ri := dynamicResource(uc, gvr, ns)
	patched, err := ri.Patch(r.Context(), name, types.PatchType(contentType), body, metav1.PatchOptions{
		DryRun:          dryRun,
		FieldValidation: fieldValidation,
	})
	if err != nil {
		writeKubeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, patched.Object)
}

func (s *Server) handleDelete(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	gvr := gvrFromPath(r)
	ns := pathNamespace(r)
	name := r.PathValue("name")

	dryRun, _ := writeOptions(r)
	opts := metav1.DeleteOptions{DryRun: dryRun}
	if value := r.URL.Query().Get("propagationPolicy"); value != "" {
		propagation := metav1.DeletionPropagation(value)
		opts.PropagationPolicy = &propagation
	}

	ri := dynamicResource(uc, gvr, ns)
	if err := ri.Delete(r.Context(), name, opts); err != nil {
		writeKubeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, metav1.Status{
		TypeMeta: metav1.TypeMeta{APIVersion: "v1", Kind: "Status"},
		Status:   metav1.StatusSuccess,
		Code:     http.StatusOK,
	})
}

func dynamicResource(uc *auth.UserClients, gvr schema.GroupVersionResource, namespace string) dynamic.ResourceInterface {
	if namespace == "" {
		return uc.Dynamic.Resource(gvr)
	}
	return uc.Dynamic.Resource(gvr).Namespace(namespace)
}

func readBody(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	if err != nil {
		return nil, err
	}
	if len(body) == 0 {
		return nil, errors.New("request body is empty")
	}
	return body, nil
}

// readObject reads a JSON resource from the request body.
func readObject(w http.ResponseWriter, r *http.Request) (*unstructured.Unstructured, bool) {
	body, err := readBody(w, r)
	if err != nil {
		writeBodyReadError(w, err)
		return nil, false
	}
	obj := &unstructured.Unstructured{}
	if _, _, err := unstructured.UnstructuredJSONScheme.Decode(body, nil, obj); err != nil {
		writeError(w, http.StatusBadRequest, "invalid resource JSON: "+err.Error())
		return nil, false
	}
	if len(obj.Object) == 0 {
		writeError(w, http.StatusBadRequest, "request body must be a JSON object")
		return nil, false
	}
	return obj, true
}

func writeBodyReadError(w http.ResponseWriter, err error) {
	var maxBytesErr *http.MaxBytesError
	if errors.As(err, &maxBytesErr) {
		writeError(w, http.StatusRequestEntityTooLarge, fmt.Sprintf("request body exceeds %d bytes", maxBytesErr.Limit))
		return
	}
	writeError(w, http.StatusBadRequest, "could not read request body: "+err.Error())
}

func listToMap(list *unstructured.UnstructuredList) map[string]any {
	metadata := map[string]any{"resourceVersion": list.GetResourceVersion()}
	if cont := list.GetContinue(); cont != "" {
		metadata["continue"] = cont
	}
	if remaining := list.GetRemainingItemCount(); remaining != nil {
		metadata["remainingItemCount"] = *remaining
	}
	items := list.Items
	if items == nil {
		items = []unstructured.Unstructured{}
	}
	return map[string]any{
		"apiVersion": list.GetAPIVersion(),
		"kind":       list.GetKind(),
		"metadata":   metadata,
		"items":      items,
	}
}
