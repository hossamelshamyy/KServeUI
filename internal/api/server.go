// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// Package api contains the HTTP handlers of the KServe UI backend.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/rest"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
	"github.com/hossamelshamyy/KServeUI/internal/catalog"
	"github.com/hossamelshamyy/KServeUI/internal/kube"
	"github.com/hossamelshamyy/KServeUI/internal/references"
	"github.com/hossamelshamyy/KServeUI/internal/version"
)

const (
	maxBodyBytes  = 2 << 20 // 2 MiB for write requests
	contentPolicy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
		"img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; " +
		"frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
)

// Options configures the router.
type Options struct {
	// WebDir is the directory that contains the built web app (index.html).
	WebDir string
	// Logger receives request logs. Defaults to slog.Default().
	Logger *slog.Logger
	// Kubeconfig is the path of a kubeconfig file used to find the API server
	// address and CA. When empty, in-cluster config and then ~/.kube/config are
	// tried.
	Kubeconfig string
	// BaseConfig overrides Kubeconfig. Used by tests.
	BaseConfig *rest.Config
	// PrometheusURL is the Prometheus base URL. Charts are hidden when empty.
	PrometheusURL string
	// PlaygroundTarget overrides the host the playground connects to.
	PlaygroundTarget string
	// KserveNamespace holds the KServe controller and its configuration.
	KserveNamespace string
	// BasePath serves the whole app under a sub-path. Defaults to "/".
	BasePath string
	// Version is the build information returned by the API. Defaults to
	// version.Get().
	Version version.Info
	// ClientIdleTTL is how long unused per-user clients are cached.
	ClientIdleTTL time.Duration
}

type route struct {
	method string
	path   string
}

// Server holds the dependencies of the HTTP handlers.
type Server struct {
	opts       Options
	logger     *slog.Logger
	clients    *auth.Provider
	catalog    *catalog.Catalog
	references *references.Registry
	info       version.Info
	routes     []route
	handler    http.Handler
}

// NewRouter returns the HTTP handler for the health check, the API and the
// web app.
func NewRouter(opts Options) (http.Handler, error) {
	s, err := NewServer(opts)
	if err != nil {
		return nil, err
	}
	return s.handler, nil
}

// NewServer creates a Server and its HTTP handler.
func NewServer(opts Options) (*Server, error) {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	base := opts.BaseConfig
	if base == nil {
		cfg, err := kube.LoadConfig(opts.Kubeconfig)
		if err != nil {
			return nil, fmt.Errorf("load Kubernetes client configuration: %w", err)
		}
		base = cfg
	}

	info := opts.Version
	if info.Version == "" && info.KServeVersion == "" {
		info = version.Get()
	}
	if opts.KserveNamespace == "" {
		opts.KserveNamespace = "kserve"
	}
	cat, err := catalog.Load()
	if err != nil {
		return nil, fmt.Errorf("load the resource catalog: %w", err)
	}
	refs, err := references.Load()
	if err != nil {
		return nil, fmt.Errorf("load the reference registry: %w", err)
	}
	opts.BasePath = normalizeBasePath(opts.BasePath)

	s := &Server{
		opts:       opts,
		logger:     logger,
		clients:    auth.NewProvider(base, opts.ClientIdleTTL),
		catalog:    cat,
		references: refs,
		info:       info,
	}

	mux := http.NewServeMux()
	s.registerRoutes(mux)

	handler := securityHeaders(requestLogging(logger, mux))
	if opts.BasePath != "/" {
		prefix := strings.TrimSuffix(opts.BasePath, "/")
		outer := http.NewServeMux()
		outer.Handle(prefix+"/", http.StripPrefix(prefix, handler))
		handler = outer
	}
	s.handler = handler
	return s, nil
}

// Handler returns the root HTTP handler.
func (s *Server) Handler() http.Handler { return s.handler }

// Routes returns the registered API routes (method and OpenAPI-style path).
func (s *Server) Routes() []route { return s.routes }

func (s *Server) registerRoutes(mux *http.ServeMux) {
	s.handle(mux, http.MethodGet, "/healthz", s.handleHealthz)
	s.handle(mux, http.MethodGet, "/api/v1/config", s.handleConfig)
	s.handle(mux, http.MethodGet, "/api/v1/catalog", s.handleCatalog)
	s.handle(mux, http.MethodGet, "/api/v1/schemas/{group}/{version}/{kind}", s.handleSchema)
	s.handle(mux, http.MethodPost, "/api/v1/auth/verify", s.withUser(s.handleAuthVerify))
	s.handle(mux, http.MethodGet, "/api/v1/version", s.withUser(s.handleVersion))
	s.handle(mux, http.MethodGet, "/api/v1/discovery", s.withUser(s.handleDiscovery))
	s.handle(mux, http.MethodGet, "/api/v1/cluster/checks", s.withUser(s.handleClusterChecks))
	s.handle(mux, http.MethodGet, "/api/v1/cluster/crds", s.withUser(s.handleCRDs))
	s.handle(mux, http.MethodGet, "/api/v1/cluster/capacity", s.withUser(s.handleCapacity))
	s.handle(mux, http.MethodGet, "/api/v1/cluster/allocations", s.withUser(s.handleAllocations))
	s.handle(mux, http.MethodGet, "/api/v1/cluster/placement", s.withUser(s.handlePlacement))
	s.handle(mux, http.MethodGet, "/api/v1/namespaces/{namespace}/quotas", s.withUser(s.handleQuotas))
	s.handle(mux, http.MethodGet, "/api/v1/references/{id}", s.withUser(s.handleReference))
	s.handle(mux, http.MethodPost, "/api/v1/validate", s.withUser(s.handleValidate))
	s.handle(mux, http.MethodPost, "/api/v1/playground/infer", s.withUser(s.handlePlayground))
	s.handle(mux, http.MethodGet, "/api/v1/metrics/status", s.withUser(s.handleMetricsStatus))
	s.handle(mux, http.MethodGet, "/api/v1/metrics/query", s.withUser(s.handleMetricsQuery))
	s.handle(mux, http.MethodGet, "/api/v1/metrics/query_range", s.withUser(s.handleMetricsQueryRange))

	s.handle(mux, http.MethodGet, "/api/v1/resources/{group}/{version}/{resource}", s.withUser(s.handleList))
	s.handle(mux, http.MethodPost, "/api/v1/resources/{group}/{version}/{resource}", s.withUser(s.handleCreate))
	s.handle(mux, http.MethodGet, "/api/v1/resources/{group}/{version}/{resource}/{namespace}/{name}", s.withUser(s.handleGet))
	s.handle(mux, http.MethodPut, "/api/v1/resources/{group}/{version}/{resource}/{namespace}/{name}", s.withUser(s.handleReplace))
	s.handle(mux, http.MethodPatch, "/api/v1/resources/{group}/{version}/{resource}/{namespace}/{name}", s.withUser(s.handlePatch))
	s.handle(mux, http.MethodDelete, "/api/v1/resources/{group}/{version}/{resource}/{namespace}/{name}", s.withUser(s.handleDelete))
	s.handle(mux, http.MethodPost, "/api/v1/resources/{group}/{version}/{resource}/{namespace}/{name}/recreate-workloads", s.withUser(s.handleRecreateWorkloads))

	s.handle(mux, http.MethodGet, "/api/v1/watch", s.withUser(s.handleWatch))
	s.handle(mux, http.MethodGet, "/api/v1/namespaces/{namespace}/pods/{name}/logs", s.withUser(s.handleLogs))
	s.handle(mux, http.MethodGet, "/api/v1/namespaces/{namespace}/events", s.withUser(s.handleEvents))
	s.handle(mux, http.MethodGet, "/api/v1/owned/{group}/{version}/{resource}/{namespace}/{name}", s.withUser(s.handleOwned))
	s.handle(mux, http.MethodGet, "/api/v1/owned/{group}/{version}/{resource}/{namespace}/{name}/graph", s.withUser(s.handleOwnedGraph))
	s.handle(mux, http.MethodGet, "/api/v1/dashboard/overview", s.withUser(s.handleDashboardOverview))

	index := filepath.Join(s.opts.WebDir, "index.html")
	_, statErr := os.Stat(index)
	mux.Handle("/", rootHandler(s.opts.WebDir, index, statErr == nil))
}

// rootHandler serves the web app for client-side routes and returns JSON
// errors for unknown API paths.
func rootHandler(webDir, index string, built bool) http.Handler {
	spa := spaHandler(webDir, index)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeError(w, http.StatusNotFound, fmt.Sprintf("no API endpoint for %s %s", r.Method, r.URL.Path))
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if !built {
			http.Error(w, "web app is not built; run make web-build", http.StatusServiceUnavailable)
			return
		}
		spa.ServeHTTP(w, r)
	})
}

func (s *Server) handle(mux *http.ServeMux, method, pattern string, handler http.HandlerFunc) {
	mux.HandleFunc(method+" "+pattern, handler)
	s.routes = append(s.routes, route{method: method, path: pattern})
}

// userHandler is a handler that needs the logged-in user's Kubernetes clients.
type userHandler func(w http.ResponseWriter, r *http.Request, uc *auth.UserClients)

func (s *Server) withUser(next userHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token, ok := bearerToken(r)
		if !ok {
			writeError(w, http.StatusUnauthorized, "authentication required: send a Kubernetes token as 'Authorization: Bearer <token>'")
			return
		}
		uc, err := s.clients.ForToken(token)
		if err != nil {
			s.logger.Error("build user clients", "error", err)
			writeError(w, http.StatusInternalServerError, "could not initialise a Kubernetes client for the token")
			return
		}
		next(w, r, uc)
	}
}

func bearerToken(r *http.Request) (string, bool) {
	header := r.Header.Get("Authorization")
	const prefix = "bearer "
	if len(header) <= len(prefix) || !strings.EqualFold(header[:len(prefix)], prefix) {
		return "", false
	}
	token := strings.TrimSpace(header[len(prefix):])
	if token == "" {
		return "", false
	}
	return token, true
}

func normalizeBasePath(base string) string {
	base = strings.TrimSpace(base)
	if base == "" || base == "/" {
		return "/"
	}
	if !strings.HasPrefix(base, "/") {
		base = "/" + base
	}
	return strings.TrimSuffix(base, "/")
}

// --- middleware ---

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", contentPolicy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	if r.status == 0 {
		r.status = code
	}
	r.ResponseWriter.WriteHeader(code)
}

func (r *statusRecorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	return r.ResponseWriter.Write(b)
}

func (r *statusRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

func (r *statusRecorder) Flush() {
	if f, ok := r.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func requestLogging(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w}
		next.ServeHTTP(rec, r)
		status := rec.status
		if status == 0 {
			status = http.StatusOK
		}
		logger.Info("request", "method", r.Method, "path", r.URL.Path, "status", status, "duration", time.Since(start))
	})
}

// --- static app ---

// spaHandler serves files from webDir and falls back to index.html so that
// client-side routes work on a hard refresh.
func spaHandler(webDir, index string) http.Handler {
	files := http.FileServer(http.Dir(webDir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		clean := path.Clean("/" + r.URL.Path)
		if clean != "/" {
			candidate := filepath.Join(webDir, filepath.FromSlash(strings.TrimPrefix(clean, "/")))
			if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
				files.ServeHTTP(w, r)
				return
			}
		}
		http.ServeFile(w, r, index)
	})
}

// --- responses ---

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func reasonFor(code int) metav1.StatusReason {
	switch code {
	case http.StatusBadRequest:
		return metav1.StatusReasonBadRequest
	case http.StatusUnauthorized:
		return metav1.StatusReasonUnauthorized
	case http.StatusForbidden:
		return metav1.StatusReasonForbidden
	case http.StatusNotFound:
		return metav1.StatusReasonNotFound
	case http.StatusMethodNotAllowed:
		return metav1.StatusReasonMethodNotAllowed
	case http.StatusUnsupportedMediaType:
		return metav1.StatusReasonUnsupportedMediaType
	case http.StatusServiceUnavailable:
		return metav1.StatusReasonServiceUnavailable
	default:
		return metav1.StatusReasonInternalError
	}
}

// writeError writes a Kubernetes-style Status object.
func writeError(w http.ResponseWriter, code int, message string) {
	writeJSON(w, code, metav1.Status{
		TypeMeta: metav1.TypeMeta{APIVersion: "v1", Kind: "Status"},
		Status:   metav1.StatusFailure,
		Message:  message,
		Reason:   reasonFor(code),
		Code:     int32(code), //nolint:gosec // HTTP status codes fit in int32
	})
}

// writeKubeError passes an error from the Kubernetes API server through with
// its original status, reason and message.
func writeKubeError(w http.ResponseWriter, err error) {
	var apiStatus apierrors.APIStatus
	if errors.As(err, &apiStatus) {
		status := apiStatus.Status()
		if status.APIVersion == "" {
			status.APIVersion = "v1"
		}
		if status.Kind == "" {
			status.Kind = "Status"
		}
		if status.Status == "" {
			status.Status = metav1.StatusFailure
		}
		if status.Code == 0 {
			status.Code = http.StatusInternalServerError
		}
		writeJSON(w, int(status.Code), status)
		return
	}
	if errors.Is(err, context.Canceled) {
		return
	}
	writeError(w, http.StatusBadGateway, "Kubernetes API request failed: "+err.Error())
}
