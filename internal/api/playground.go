// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

const (
	playgroundMaxBodyBytes     = 1 << 20  // 1 MiB request body
	playgroundMaxResponseBytes = 10 << 20 // 10 MiB response body
	playgroundTimeout          = 60 * time.Second
	playgroundMaxHeaders       = 16
)

type playgroundRequest struct {
	Group     string            `json:"group"`
	Version   string            `json:"version"`
	Resource  string            `json:"resource"`
	Namespace string            `json:"namespace"`
	Name      string            `json:"name"`
	Path      string            `json:"path"`
	Method    string            `json:"method"`
	Headers   map[string]string `json:"headers"`
	Body      string            `json:"body"`
}

type playgroundResponse struct {
	Status      int    `json:"status"`
	LatencyMs   int64  `json:"latencyMs"`
	ContentType string `json:"contentType,omitempty"`
	Body        string `json:"body"`
	Truncated   bool   `json:"truncated"`
}

// handlePlayground sends one test inference request to a deployed service.
//
// The destination is always derived from the selected resource: its status URL
// (status.url or the first status.addresses entry), optionally connected to
// KSERVE_UI_PLAYGROUND_TARGET while keeping the original Host header. The
// request never contains a URL, only a path appended to that destination.
// Only http and https are allowed, redirects are not followed, headers are
// restricted to Authorization, Content-Type and x-* names, and the request and
// response sizes and the timeout are capped.
func (s *Server) handlePlayground(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	var req playgroundRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2*maxBodyBytes))
	if err := decoder.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid playground request: "+err.Error())
		return
	}
	if req.Name == "" || req.Resource == "" || req.Version == "" {
		writeError(w, http.StatusBadRequest, "version, resource and name are required")
		return
	}
	if len(req.Body) > playgroundMaxBodyBytes {
		writeError(w, http.StatusRequestEntityTooLarge, fmt.Sprintf("request body exceeds %d bytes", playgroundMaxBodyBytes))
		return
	}

	group := req.Group
	if group == "core" {
		group = ""
	}
	gvr := schema.GroupVersionResource{Group: group, Version: req.Version, Resource: req.Resource}
	ri := dynamicResource(uc, gvr, req.Namespace)
	target, err := ri.Get(r.Context(), req.Name, metav1.GetOptions{})
	if err != nil {
		writeKubeError(w, err)
		return
	}

	statusURL := playgroundStatusURL(target)
	if statusURL == "" {
		writeError(w, http.StatusBadRequest, "this resource has no URL in status yet; wait until it is ready")
		return
	}

	spec := playgroundTarget{
		StatusURL:      statusURL,
		Path:           req.Path,
		Method:         req.Method,
		Headers:        req.Headers,
		Body:           req.Body,
		OverrideTarget: s.opts.PlaygroundTarget,
	}
	requestURL, host, method, err := buildPlaygroundRequest(spec)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	result, err := forwardPlayground(r.Context(), requestURL, host, method, filterPlaygroundHeaders(spec.Headers), spec.Body)
	if err != nil {
		if errors.Is(err, errPlaygroundUnreachable) {
			writeError(w, http.StatusBadGateway, "could not reach the service: "+err.Error())
			return
		}
		writeError(w, http.StatusBadGateway, "playground request failed: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

type playgroundTarget struct {
	StatusURL      string
	Path           string
	Method         string
	Headers        map[string]string
	Body           string
	OverrideTarget string
}

var errPlaygroundUnreachable = errors.New("unreachable")

func playgroundStatusURL(object *unstructured.Unstructured) string {
	if value, found, _ := unstructured.NestedString(object.Object, "status", "url"); found && value != "" {
		return value
	}
	addresses, found, _ := unstructured.NestedSlice(object.Object, "status", "addresses")
	if !found {
		return ""
	}
	for _, address := range addresses {
		if entry, ok := address.(map[string]any); ok {
			if value, ok := entry["url"].(string); ok && value != "" {
				return value
			}
		}
	}
	return ""
}

// buildPlaygroundRequest validates the derived target and returns the URL to
// call, the Host header to send and the HTTP method.
func buildPlaygroundRequest(spec playgroundTarget) (requestURL, host, method string, err error) {
	parsed, err := url.Parse(spec.StatusURL)
	if err != nil {
		return "", "", "", fmt.Errorf("the service URL in status is invalid")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return "", "", "", fmt.Errorf("only http and https service URLs are supported")
	}
	if parsed.Host == "" {
		return "", "", "", fmt.Errorf("the service URL in status has no host")
	}
	host = parsed.Host

	method = strings.ToUpper(strings.TrimSpace(spec.Method))
	if method == "" {
		method = http.MethodPost
	}
	if method != http.MethodPost && method != http.MethodGet {
		return "", "", "", fmt.Errorf("only GET and POST requests are supported")
	}

	if spec.Path != "" {
		if !strings.HasPrefix(spec.Path, "/") || strings.HasPrefix(spec.Path, "//") || strings.Contains(spec.Path, "://") || strings.Contains(spec.Path, "\\") {
			return "", "", "", fmt.Errorf("the request path must be an absolute path on the service")
		}
		parsed.Path = spec.Path
		parsed.RawPath = ""
		parsed.RawQuery = ""
		parsed.Fragment = ""
	}

	if spec.OverrideTarget != "" {
		target := spec.OverrideTarget
		if !strings.Contains(target, "://") {
			target = "http://" + target
		}
		override, parseErr := url.Parse(target)
		if parseErr != nil || override.Host == "" || (override.Scheme != "http" && override.Scheme != "https") {
			return "", "", "", fmt.Errorf("KSERVE_UI_PLAYGROUND_TARGET is not a valid http(s) address")
		}
		parsed.Scheme = override.Scheme
		parsed.Host = override.Host
		if override.Path != "" && override.Path != "/" {
			parsed.Path = strings.TrimSuffix(override.Path, "/") + parsed.Path
		}
	}
	return parsed.String(), host, method, nil
}

// filterPlaygroundHeaders keeps Authorization, Content-Type and x-* headers.
func filterPlaygroundHeaders(headers map[string]string) http.Header {
	out := http.Header{}
	count := 0
	for key, value := range headers {
		if count >= playgroundMaxHeaders || len(key) > 128 || len(value) > 8192 {
			continue
		}
		lower := strings.ToLower(strings.TrimSpace(key))
		if lower == "" || strings.ContainsAny(lower, "\r\n") || strings.ContainsAny(value, "\r\n") {
			continue
		}
		if lower == "authorization" || lower == "content-type" || strings.HasPrefix(lower, "x-") {
			out.Set(key, value)
			count++
		}
	}
	return out
}

func forwardPlayground(ctx context.Context, requestURL, host, method string, headers http.Header, body string) (*playgroundResponse, error) {
	var reader io.Reader
	if body != "" {
		reader = bytes.NewBufferString(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, requestURL, reader)
	if err != nil {
		return nil, err
	}
	for key, values := range headers {
		for _, value := range values {
			req.Header.Add(key, value)
		}
	}
	if req.Header.Get("Content-Type") == "" && body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	// Keep the Host of the service URL even when connecting through an
	// override target such as an in-cluster gateway.
	req.Host = host

	client := &http.Client{
		Timeout: playgroundTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	start := time.Now()
	resp, err := client.Do(req)
	latency := time.Since(start).Milliseconds()
	if err != nil {
		return nil, fmt.Errorf("%w: %w", errPlaygroundUnreachable, err)
	}
	defer func() { _ = resp.Body.Close() }()

	data, err := io.ReadAll(io.LimitReader(resp.Body, playgroundMaxResponseBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read response: %w", err)
	}
	truncated := len(data) > playgroundMaxResponseBytes
	if truncated {
		data = data[:playgroundMaxResponseBytes]
	}
	return &playgroundResponse{
		Status:      resp.StatusCode,
		LatencyMs:   latency,
		ContentType: resp.Header.Get("Content-Type"),
		Body:        string(data),
		Truncated:   truncated,
	}, nil
}
