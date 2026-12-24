// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"k8s.io/client-go/rest"
)

func testRouter(t *testing.T, prometheusURL string) http.Handler {
	t.Helper()
	handler, err := NewRouter(Options{
		WebDir:        t.TempDir(),
		Logger:        slog.New(slog.NewTextHandler(io.Discard, nil)),
		BaseConfig:    &rest.Config{Host: "http://127.0.0.1:1"},
		PrometheusURL: prometheusURL,
	})
	if err != nil {
		t.Fatalf("NewRouter: %v", err)
	}
	return handler
}

func TestBuildPlaygroundRequest(t *testing.T) {
	base := playgroundTarget{StatusURL: "http://demo.default.example.com"}

	gotURL, host, method, err := buildPlaygroundRequest(playgroundTarget{
		StatusURL: base.StatusURL, Path: "/v1/models/demo:predict",
	})
	if err != nil {
		t.Fatalf("build: %v", err)
	}
	if gotURL != "http://demo.default.example.com/v1/models/demo:predict" || host != "demo.default.example.com" || method != http.MethodPost {
		t.Errorf("url=%q host=%q method=%q", gotURL, host, method)
	}

	// An override target is connected to, but the original Host is kept.
	gotURL, host, _, err = buildPlaygroundRequest(playgroundTarget{
		StatusURL: "https://demo.default.example.com", Path: "/v1/models/demo:explain",
		Method: "GET", OverrideTarget: "http://127.0.0.1:8081",
	})
	if err != nil {
		t.Fatalf("build with override: %v", err)
	}
	if gotURL != "http://127.0.0.1:8081/v1/models/demo:explain" || host != "demo.default.example.com" {
		t.Errorf("override url=%q host=%q", gotURL, host)
	}

	badCases := []playgroundTarget{
		{StatusURL: "ftp://demo.default.example.com"},
		{StatusURL: "not a url"},
		{StatusURL: "http://demo.default.example.com", Path: "relative"},
		{StatusURL: "http://demo.default.example.com", Path: "//evil.example.com/x"},
		{StatusURL: "http://demo.default.example.com", Path: "http://evil.example.com/x"},
		{StatusURL: "http://demo.default.example.com", Method: "DELETE"},
		{StatusURL: "http://demo.default.example.com", OverrideTarget: "ftp://proxy:80"},
	}
	for _, tc := range badCases {
		if _, _, _, err := buildPlaygroundRequest(tc); err == nil {
			t.Errorf("buildPlaygroundRequest(%+v) should fail", tc)
		}
	}
}

func TestFilterPlaygroundHeaders(t *testing.T) {
	headers := filterPlaygroundHeaders(map[string]string{
		"Authorization": "Bearer token",
		"content-type":  "application/json",
		"X-Trace-Id":    "abc",
		"X-Bad\r\n":     "ignored",
		"Cookie":        "secret=1",
		"Host":          "evil.example.com",
	})
	if headers.Get("Authorization") != "Bearer token" || headers.Get("Content-Type") != "application/json" || headers.Get("X-Trace-Id") != "abc" {
		t.Errorf("allowed headers missing: %v", headers)
	}
	for _, blocked := range []string{"Cookie", "Host", "X-Bad"} {
		if headers.Get(blocked) != "" {
			t.Errorf("header %s should be dropped", blocked)
		}
	}
}

func TestForwardPlayground(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "service.default.example.com" {
			http.Error(w, "wrong host", http.StatusBadRequest)
			return
		}
		body, _ := io.ReadAll(r.Body)
		if string(body) != `{"instances":[[1]]}` {
			http.Error(w, "unexpected body", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"predictions":[0]}`))
	}))
	defer upstream.Close()

	target, err := url.Parse(upstream.URL)
	if err != nil {
		t.Fatalf("parse upstream: %v", err)
	}
	headers := http.Header{}
	headers.Set("Authorization", "Bearer model-token")
	result, err := forwardPlayground(t.Context(), target.String()+"/v1/models/demo:predict", "service.default.example.com", http.MethodPost, headers, `{"instances":[[1]]}`)
	if err != nil {
		t.Fatalf("forward: %v", err)
	}
	if result.Status != 200 || result.LatencyMs < 0 || !strings.Contains(result.Body, "predictions") || result.Truncated {
		t.Errorf("result = %+v", result)
	}
}

func TestMetricsProxy(t *testing.T) {
	var gotPath, gotQuery string
	prometheus := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotQuery = r.URL.RawQuery
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"success","data":{"resultType":"vector","result":[]}}`))
	}))
	defer prometheus.Close()

	handler := testRouter(t, prometheus.URL)
	token := map[string]string{"Authorization": "Bearer test-token"}

	t.Run("query forwards only allowed parameters", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/metrics/query?query=up&time=123&url=http://evil.example.com", nil)
		for k, v := range token {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		if gotPath != "/api/v1/query" || gotQuery != "query=up&time=123" {
			t.Errorf("prometheus received path=%q query=%q", gotPath, gotQuery)
		}
		if !strings.Contains(rec.Body.String(), `"status":"success"`) {
			t.Errorf("body = %s", rec.Body.String())
		}
	})

	t.Run("query_range forwards its parameters", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/metrics/query_range?query=up&start=1&end=2&step=60&evil=1", nil)
		for k, v := range token {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		if gotPath != "/api/v1/query_range" || gotQuery != "end=2&query=up&start=1&step=60" {
			t.Errorf("prometheus received path=%q query=%q", gotPath, gotQuery)
		}
	})

	t.Run("a missing query is rejected", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/metrics/query", nil)
		for k, v := range token {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400", rec.Code)
		}
	})

	t.Run("status without Prometheus is 503", func(t *testing.T) {
		handler := testRouter(t, "")
		req := httptest.NewRequest(http.MethodGet, "/api/v1/metrics/query?query=up", nil)
		for k, v := range token {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("status = %d, want 503", rec.Code)
		}
		req = httptest.NewRequest(http.MethodGet, "/api/v1/metrics/status", nil)
		for k, v := range token {
			req.Header.Set(k, v)
		}
		rec = httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"configured":false`) {
			t.Fatalf("status body = %d %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("prometheus errors are passed as 502", func(t *testing.T) {
		failing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, "bad query", http.StatusBadRequest)
		}))
		defer failing.Close()
		handler := testRouter(t, failing.URL)
		req := httptest.NewRequest(http.MethodGet, "/api/v1/metrics/query?query=bad(", nil)
		for k, v := range token {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadGateway || !strings.Contains(rec.Body.String(), "bad query") {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})
}
