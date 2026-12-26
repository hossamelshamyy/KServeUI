// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"net/http"
	"strings"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

// handleEvents lists events in a namespace, optionally filtered by involved
// object. Query parameters:
//
//	fieldSelector        raw field selector passed to the API server
//	involvedObjectName   selects events about this object name
//	involvedObjectKind   selects events about this object kind
//	labelSelector        label selector
func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	q := r.URL.Query()
	ns := r.PathValue("namespace")

	selectors := make([]string, 0, 3)
	if selector := q.Get("fieldSelector"); selector != "" {
		selectors = append(selectors, selector)
	}
	if name := q.Get("involvedObjectName"); name != "" {
		selectors = append(selectors, "involvedObject.name="+name)
	}
	if kind := q.Get("involvedObjectKind"); kind != "" {
		selectors = append(selectors, "involvedObject.kind="+kind)
	}

	list, err := uc.Typed.CoreV1().Events(ns).List(r.Context(), metav1.ListOptions{
		FieldSelector: strings.Join(selectors, ","),
		LabelSelector: q.Get("labelSelector"),
	})
	if err != nil {
		writeKubeError(w, err)
		return
	}
	list.TypeMeta = metav1.TypeMeta{APIVersion: "v1", Kind: "EventList"}
	writeJSON(w, http.StatusOK, list)
}
