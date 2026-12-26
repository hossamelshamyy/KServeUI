// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"k8s.io/client-go/rest"

	"github.com/hossamelshamyy/KServeUI/internal/version"
)

func testOptions(webDir string) Options {
	return Options{
		WebDir: webDir,
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)),
		// Never contacted by these tests; only used to build the router.
		BaseConfig: &rest.Config{Host: "http://127.0.0.1:1"},
		Version:    version.Info{Version: "0.21.0", KServeVersion: "v0.21.0"},
	}
}

func newTestRouter(t *testing.T, webDir string) http.Handler {
	t.Helper()
	handler, err := NewRouter(testOptions(webDir))
	if err != nil {
		t.Fatalf("NewRouter: %v", err)
	}
	return handler
}

func do(t *testing.T, handler http.Handler, method, target string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, target, nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestHealthz(t *testing.T) {
	router := newTestRouter(t, t.TempDir())

	rec := do(t, router, http.MethodGet, "/healthz")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if got := rec.Header().Get("Content-Type"); got != "application/json" {
		t.Fatalf("Content-Type = %q, want application/json", got)
	}
	if !strings.Contains(rec.Body.String(), `"status":"ok"`) {
		t.Fatalf("body = %q, want status ok", rec.Body.String())
	}
}

func TestServesStaticFilesAndIndex(t *testing.T) {
	webDir := t.TempDir()
	mustWrite(t, filepath.Join(webDir, "index.html"), "<html>app shell</html>")
	mustWrite(t, filepath.Join(webDir, "assets", "app.js"), "console.log('app')")
	router := newTestRouter(t, webDir)

	t.Run("static file", func(t *testing.T) {
		rec := do(t, router, http.MethodGet, "/assets/app.js")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}
		if got := rec.Body.String(); got != "console.log('app')" {
			t.Fatalf("body = %q", got)
		}
	})

	t.Run("client route falls back to index", func(t *testing.T) {
		rec := do(t, router, http.MethodGet, "/k/serving.kserve.io/v1beta1/inferenceservices")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}
		if got := rec.Body.String(); got != "<html>app shell</html>" {
			t.Fatalf("body = %q", got)
		}
	})

	t.Run("security headers are set", func(t *testing.T) {
		rec := do(t, router, http.MethodGet, "/")
		if got := rec.Header().Get("Content-Security-Policy"); !strings.Contains(got, "default-src 'self'") {
			t.Fatalf("Content-Security-Policy = %q", got)
		}
		if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
			t.Fatalf("X-Content-Type-Options = %q", got)
		}
		if got := rec.Header().Get("X-Frame-Options"); got != "DENY" {
			t.Fatalf("X-Frame-Options = %q", got)
		}
	})

	t.Run("path traversal does not escape web dir", func(t *testing.T) {
		rec := do(t, router, http.MethodGet, "/..%2f..%2fetc%2fpasswd")
		if rec.Code == http.StatusOK {
			if got := rec.Body.String(); got != "<html>app shell</html>" {
				t.Fatalf("traversal served %q instead of the app shell", got)
			}
		} else if rec.Code != http.StatusBadRequest && rec.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want 400, 404 or 200 with app shell", rec.Code)
		}
	})

	t.Run("unknown method is rejected", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/", nil)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusMethodNotAllowed {
			t.Fatalf("status = %d, want 405", rec.Code)
		}
	})
}

func TestWebAppNotBuilt(t *testing.T) {
	router := newTestRouter(t, t.TempDir())

	rec := do(t, router, http.MethodGet, "/")

	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "not built") {
		t.Fatalf("body = %q, want a helpful message", rec.Body.String())
	}
}

func TestConfigEndpoint(t *testing.T) {
	opts := testOptions(t.TempDir())
	opts.PrometheusURL = "http://prometheus:9090"
	handler, err := NewRouter(opts)
	if err != nil {
		t.Fatalf("NewRouter: %v", err)
	}

	rec := do(t, handler, http.MethodGet, "/api/v1/config")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var body configResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if body.UIVersion != "0.21.0" || body.KServeVersion != "v0.21.0" {
		t.Fatalf("versions = %q / %q", body.UIVersion, body.KServeVersion)
	}
	if !body.PrometheusConfigured {
		t.Fatal("prometheusConfigured = false, want true")
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("Cache-Control = %q, want no-store", got)
	}
}

func TestAPIRequiresToken(t *testing.T) {
	router := newTestRouter(t, t.TempDir())

	for _, target := range []string{
		"/api/v1/resources/serving.kserve.io/v1beta1/inferenceservices",
		"/api/v1/resources/serving.kserve.io/v1beta1/inferenceservices/default/demo",
		"/api/v1/watch?version=v1beta1&resource=inferenceservices",
		"/api/v1/namespaces/default/pods/demo/logs",
		"/api/v1/namespaces/default/events",
		"/api/v1/version",
		"/api/v1/auth/verify",
		"/api/v1/discovery",
		"/api/v1/cluster/checks",
		"/api/v1/owned/serving.kserve.io/v1beta1/inferenceservices/default/demo",
	} {
		rec := do(t, router, http.MethodGet, target)
		want := http.StatusUnauthorized
		if target == "/api/v1/auth/verify" {
			rec = do(t, router, http.MethodPost, target)
		}
		if rec.Code != want {
			t.Errorf("%s: status = %d, want %d", target, rec.Code, want)
		}
		var status metav1Status
		if err := json.Unmarshal(rec.Body.Bytes(), &status); err != nil {
			t.Errorf("%s: response is not a Status object: %v", target, err)
			continue
		}
		if status.Kind != "Status" || status.Code != http.StatusUnauthorized {
			t.Errorf("%s: Status = %+v", target, status)
		}
	}
}

func TestBearerTokenParsing(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	if _, ok := bearerToken(req); ok {
		t.Fatal("missing header should not yield a token")
	}
	req.Header.Set("Authorization", "Basic abc")
	if _, ok := bearerToken(req); ok {
		t.Fatal("Basic auth should not yield a token")
	}
	req.Header.Set("Authorization", "Bearer ")
	if _, ok := bearerToken(req); ok {
		t.Fatal("empty bearer should not yield a token")
	}
	req.Header.Set("Authorization", "bearer   secret-token  ")
	token, ok := bearerToken(req)
	if !ok || token != "secret-token" {
		t.Fatalf("token = %q, ok = %v", token, ok)
	}
}

func TestUnknownAPIPathIsJSON404(t *testing.T) {
	router := newTestRouter(t, t.TempDir())

	rec := do(t, router, http.MethodGet, "/api/v1/does-not-exist")

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404 (not the app shell)", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
		t.Fatalf("Content-Type = %q, want application/json", ct)
	}
}

func TestCatalogAndSchemaEndpoints(t *testing.T) {
	router := newTestRouter(t, t.TempDir())

	rec := do(t, router, http.MethodGet, "/api/v1/catalog")
	if rec.Code != http.StatusOK {
		t.Fatalf("catalog status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var cat struct {
		KServeVersion string `json:"kserveVersion"`
		Sections      []struct {
			ID        string `json:"id"`
			Resources []struct {
				Kind    string `json:"kind"`
				KServe  bool   `json:"kserve"`
				Section string `json:"section"`
			} `json:"resources"`
		} `json:"sections"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &cat); err != nil {
		t.Fatalf("decode catalog: %v", err)
	}
	if cat.KServeVersion != "v0.21.0" {
		t.Fatalf("kserveVersion = %q, want v0.21.0", cat.KServeVersion)
	}
	kserveKinds := 0
	for _, s := range cat.Sections {
		for _, r := range s.Resources {
			if r.KServe {
				kserveKinds++
			}
		}
	}
	if kserveKinds != 12 {
		t.Fatalf("catalog has %d KServe kinds, want 12", kserveKinds)
	}

	rec = do(t, router, http.MethodGet, "/api/v1/schemas/serving.kserve.io/v1beta1/InferenceService")
	if rec.Code != http.StatusOK {
		t.Fatalf("schema status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var schema struct {
		Kind            string         `json:"kind"`
		Storage         bool           `json:"storage"`
		OpenAPIV3Schema map[string]any `json:"openAPIV3Schema"`
		SourceManifest  string         `json:"sourceManifest"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &schema); err != nil {
		t.Fatalf("decode schema: %v", err)
	}
	if schema.Kind != "InferenceService" || !schema.Storage || schema.OpenAPIV3Schema["type"] != "object" {
		t.Fatalf("schema = kind %q storage %v", schema.Kind, schema.Storage)
	}
	if schema.SourceManifest == "" {
		t.Fatal("schema has no sourceManifest provenance")
	}

	rec = do(t, router, http.MethodGet, "/api/v1/schemas/serving.kserve.io/v1beta1/NotAKind")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("unknown schema status = %d, want 404", rec.Code)
	}
}

func TestImageTag(t *testing.T) {
	cases := []struct {
		image string
		want  string
	}{
		{"kserve/kserve-controller:v0.21.0", "v0.21.0"},
		{"localhost:5000/kserve/kserve-controller:v0.21.0", "v0.21.0"},
		{"kserve/kserve-controller", ""},
		{"kserve/kserve-controller:latest", ""},
		{"localhost:5000/kserve/controller", ""},
		{"kserve/kserve-controller@sha256:abc", ""},
	}
	for _, tc := range cases {
		if got := imageTag(tc.image); got != tc.want {
			t.Errorf("imageTag(%q) = %q, want %q", tc.image, got, tc.want)
		}
	}
}

type metav1Status struct {
	Kind    string `json:"kind"`
	Status  string `json:"status"`
	Message string `json:"message"`
	Code    int32  `json:"code"`
}

func mustWrite(t *testing.T, name, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(name), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(name, []byte(content), 0o600); err != nil {
		t.Fatalf("write %s: %v", name, err)
	}
}
