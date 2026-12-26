// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

const (
	metricsTimeout          = 15 * time.Second
	metricsMaxResponseBytes = 5 << 20
	metricsMaxErrorBytes    = 4 << 10
)

func (s *Server) handleMetricsStatus(w http.ResponseWriter, _ *http.Request, _ *auth.UserClients) {
	writeJSON(w, http.StatusOK, map[string]any{"configured": s.opts.PrometheusURL != ""})
}

func (s *Server) handleMetricsQuery(w http.ResponseWriter, r *http.Request, _ *auth.UserClients) {
	s.proxyMetrics(w, r, "/api/v1/query", []string{"query", "time", "timeout"})
}

func (s *Server) handleMetricsQueryRange(w http.ResponseWriter, r *http.Request, _ *auth.UserClients) {
	s.proxyMetrics(w, r, "/api/v1/query_range", []string{"query", "start", "end", "step", "timeout"})
}

// proxyMetrics forwards only the two Prometheus query endpoints, with a fixed
// set of query parameters. No other Prometheus URL is reachable through the UI.
func (s *Server) proxyMetrics(w http.ResponseWriter, r *http.Request, endpoint string, allowed []string) {
	if s.opts.PrometheusURL == "" {
		writeError(w, http.StatusServiceUnavailable, "Prometheus is not configured; set KSERVE_UI_PROMETHEUS_URL to enable metrics")
		return
	}
	base, err := url.Parse(s.opts.PrometheusURL)
	if err != nil || base.Host == "" || (base.Scheme != "http" && base.Scheme != "https") {
		writeError(w, http.StatusInternalServerError, "KSERVE_UI_PROMETHEUS_URL is not a valid http(s) URL")
		return
	}
	target := *base
	target.Path = strings.TrimSuffix(base.Path, "/") + endpoint
	target.RawQuery = ""

	incoming := r.URL.Query()
	filtered := url.Values{}
	for _, key := range allowed {
		if values, ok := incoming[key]; ok && len(values) > 0 {
			filtered.Set(key, values[0])
		}
	}
	if filtered.Get("query") == "" {
		writeError(w, http.StatusBadRequest, "the query parameter is required")
		return
	}
	target.RawQuery = filtered.Encode()

	ctx, cancel := context.WithTimeout(r.Context(), metricsTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		writeError(w, http.StatusBadGateway, "invalid Prometheus request: "+err.Error())
		return
	}
	req.Header.Set("Accept", "application/json")

	client := &http.Client{Timeout: metricsTimeout}
	resp, err := client.Do(req)
	if err != nil {
		writeError(w, http.StatusBadGateway, "could not reach Prometheus: "+err.Error())
		return
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		detail, _ := io.ReadAll(io.LimitReader(resp.Body, metricsMaxErrorBytes))
		message := strings.TrimSpace(string(detail))
		if message == "" {
			message = resp.Status
		}
		writeError(w, http.StatusBadGateway, fmt.Sprintf("Prometheus returned %d: %s", resp.StatusCode, message))
		return
	}

	data, err := io.ReadAll(io.LimitReader(resp.Body, metricsMaxResponseBytes))
	if err != nil {
		writeError(w, http.StatusBadGateway, "could not read the Prometheus response: "+err.Error())
		return
	}
	// Make sure the body is JSON before passing it on.
	if !json.Valid(data) {
		writeError(w, http.StatusBadGateway, "Prometheus returned a non-JSON response")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
