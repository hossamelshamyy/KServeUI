// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

const (
	watchDefaultTimeoutSeconds = 300
	watchMaxTimeoutSeconds     = 3600
)

// handleWatch streams Kubernetes watch events as Server-Sent Events. Each
// event is sent as:
//
//	event: ADDED | MODIFIED | DELETED | BOOKMARK | ERROR
//	data: <the Kubernetes object as JSON>
//
// The stream ends after timeoutSeconds (default 300, maximum 3600) and the
// client reconnects.
func (s *Server) handleWatch(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	q := r.URL.Query()

	timeout := int64(watchDefaultTimeoutSeconds)
	if value := q.Get("timeoutSeconds"); value != "" {
		parsed, err := strconv.ParseInt(value, 10, 64)
		if err != nil || parsed < 1 {
			writeError(w, http.StatusBadRequest, "timeoutSeconds must be a positive integer")
			return
		}
		timeout = min(parsed, watchMaxTimeoutSeconds)
	}

	gvr := gvrFromParts(q.Get("group"), q.Get("version"), q.Get("resource"))
	if gvr.Version == "" || gvr.Resource == "" {
		writeError(w, http.StatusBadRequest, "query parameters version and resource are required")
		return
	}

	opts := metav1.ListOptions{
		LabelSelector:       q.Get("labelSelector"),
		FieldSelector:       q.Get("fieldSelector"),
		Watch:               true,
		AllowWatchBookmarks: true,
		TimeoutSeconds:      &timeout,
		ResourceVersion:     q.Get("resourceVersion"),
	}

	ri := dynamicResource(uc, gvr, q.Get("namespace"))
	watcher, err := ri.Watch(r.Context(), opts)
	if err != nil {
		writeKubeError(w, err)
		return
	}
	defer watcher.Stop()

	header := w.Header()
	header.Set("Content-Type", "text/event-stream")
	header.Set("Cache-Control", "no-cache")
	header.Set("Connection", "keep-alive")
	header.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	controller := http.NewResponseController(w)
	if _, err := fmt.Fprint(w, "retry: 3000\n\n"); err != nil {
		return
	}
	if err := controller.Flush(); err != nil {
		return
	}

	for {
		select {
		case <-r.Context().Done():
			return
		case event, ok := <-watcher.ResultChan():
			if !ok {
				return
			}
			payload, ok := watchEventPayload(event.Object)
			if !ok {
				continue
			}
			if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event.Type, payload); err != nil {
				return
			}
			if err := controller.Flush(); err != nil {
				return
			}
		}
	}
}

func watchEventPayload(obj any) ([]byte, bool) {
	switch typed := obj.(type) {
	case *unstructured.Unstructured:
		data, err := json.Marshal(typed.Object)
		return data, err == nil
	case *metav1.Status:
		data, err := json.Marshal(typed)
		return data, err == nil
	default:
		data, err := json.Marshal(obj)
		return data, err == nil
	}
}
