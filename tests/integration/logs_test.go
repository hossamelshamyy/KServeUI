// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package integration

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"k8s.io/client-go/rest"

	"github.com/hossamelshamyy/KServeUI/internal/api"
	"github.com/hossamelshamyy/KServeUI/internal/version"
)

// TestLogsProxy runs the logs endpoint against a fake API server that serves
// the pod log subresource, so streaming and error pass-through can be checked
// without a kubelet.
func TestLogsProxy(t *testing.T) {
	continueCh := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/namespaces/default/pods/demo/log" {
			writeStatus(w, http.StatusNotFound, "NotFound", fmt.Sprintf("pods %q not found", "demo"))
			return
		}
		if r.Header.Get("Authorization") != "Bearer log-token" {
			writeStatus(w, http.StatusUnauthorized, "Unauthorized", "Unauthorized")
			return
		}
		q := r.URL.Query()
		if q.Get("container") != "app" {
			writeStatus(w, http.StatusBadRequest, "BadRequest", "container app is not valid for pod demo")
			return
		}
		flusher, _ := w.(http.Flusher)
		w.Header().Set("Content-Type", "text/plain")
		if q.Get("follow") == "true" {
			w.WriteHeader(http.StatusOK)
			_, _ = fmt.Fprint(w, "line one\n")
			flusher.Flush()
			select {
			case <-continueCh:
			case <-r.Context().Done():
				return
			}
			_, _ = fmt.Fprint(w, "line two\n")
			flusher.Flush()
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = fmt.Fprint(w, "history\n")
		flusher.Flush()
	}))
	defer upstream.Close()

	handler, err := api.NewRouter(api.Options{
		WebDir:     t.TempDir(),
		Logger:     quietLogger(),
		BaseConfig: &rest.Config{Host: upstream.URL},
		Version:    version.Info{Version: "0.21.0", KServeVersion: "v0.21.0"},
	})
	if err != nil {
		t.Fatalf("NewRouter: %v", err)
	}
	srv := httptest.NewServer(handler)
	defer srv.Close()

	t.Run("follow streams and flushes as data arrives", func(t *testing.T) {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/v1/namespaces/default/pods/demo/logs?container=app&follow=true&tailLines=10", nil)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		req.Header.Set("Authorization", "Bearer log-token")
		resp, err := srv.Client().Do(req)
		if err != nil {
			t.Fatalf("request: %v", err)
		}
		defer func() { _ = resp.Body.Close() }()

		if resp.StatusCode != http.StatusOK {
			body, _ := io.ReadAll(resp.Body)
			t.Fatalf("status = %d, body = %s", resp.StatusCode, body)
		}
		if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/plain") {
			t.Fatalf("Content-Type = %q, want text/plain", ct)
		}

		reader := bufio.NewReader(resp.Body)
		// This read only returns if the first line is flushed before the
		// upstream stream ends.
		first, err := reader.ReadString('\n')
		if err != nil || first != "line one\n" {
			t.Fatalf("first line = %q, err = %v", first, err)
		}
		close(continueCh)
		second, err := reader.ReadString('\n')
		if err != nil || second != "line two\n" {
			t.Fatalf("second line = %q, err = %v", second, err)
		}
		rest, err := io.ReadAll(reader)
		if err != nil || len(rest) != 0 {
			t.Fatalf("trailing data = %q, err = %v", rest, err)
		}
	})

	t.Run("without follow the history is returned", func(t *testing.T) {
		req, err := http.NewRequest(http.MethodGet, srv.URL+"/api/v1/namespaces/default/pods/demo/logs?container=app", nil)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		req.Header.Set("Authorization", "Bearer log-token")
		resp, err := srv.Client().Do(req)
		if err != nil {
			t.Fatalf("request: %v", err)
		}
		defer func() { _ = resp.Body.Close() }()
		body, _ := io.ReadAll(resp.Body)
		if resp.StatusCode != http.StatusOK || string(body) != "history\n" {
			t.Fatalf("status = %d, body = %q", resp.StatusCode, body)
		}
	})

	t.Run("missing pod returns the API server error", func(t *testing.T) {
		req, err := http.NewRequest(http.MethodGet, srv.URL+"/api/v1/namespaces/default/pods/missing/logs?container=app", nil)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		req.Header.Set("Authorization", "Bearer log-token")
		resp, err := srv.Client().Do(req)
		if err != nil {
			t.Fatalf("request: %v", err)
		}
		defer func() { _ = resp.Body.Close() }()
		body, _ := io.ReadAll(resp.Body)
		if resp.StatusCode != http.StatusNotFound {
			t.Fatalf("status = %d, want 404; body = %s", resp.StatusCode, body)
		}
		if !strings.Contains(string(body), `"kind":"Status"`) || !strings.Contains(string(body), "not found") {
			t.Fatalf("body = %s, want a Status with a not found message", body)
		}
	})

	t.Run("missing token is rejected before reaching the API server", func(t *testing.T) {
		resp, err := srv.Client().Get(srv.URL + "/api/v1/namespaces/default/pods/demo/logs?container=app")
		if err != nil {
			t.Fatalf("request: %v", err)
		}
		defer func() { _ = resp.Body.Close() }()
		if resp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("status = %d, want 401", resp.StatusCode)
		}
	})
}

func writeStatus(w http.ResponseWriter, code int, reason, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_, _ = fmt.Fprintf(w, `{"kind":"Status","apiVersion":"v1","status":"Failure","message":%q,"reason":%q,"code":%d}`, message, reason, code)
}
