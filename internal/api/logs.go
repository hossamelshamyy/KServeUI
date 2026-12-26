// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"io"
	"net/http"
	"strconv"

	corev1 "k8s.io/api/core/v1"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

// handleLogs streams the logs of a pod container. With follow=true the
// response is streamed and flushed as data arrives.
func (s *Server) handleLogs(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	q := r.URL.Query()
	ns := r.PathValue("namespace")
	name := r.PathValue("name")

	opts := &corev1.PodLogOptions{
		Container:  q.Get("container"),
		Follow:     q.Get("follow") == "true",
		Timestamps: q.Get("timestamps") == "true",
	}
	if value := q.Get("tailLines"); value != "" {
		n, err := strconv.ParseInt(value, 10, 64)
		if err != nil || n < 0 {
			writeError(w, http.StatusBadRequest, "tailLines must be a non-negative integer")
			return
		}
		opts.TailLines = &n
	}
	if value := q.Get("sinceSeconds"); value != "" {
		n, err := strconv.ParseInt(value, 10, 64)
		if err != nil || n < 0 {
			writeError(w, http.StatusBadRequest, "sinceSeconds must be a non-negative integer")
			return
		}
		opts.SinceSeconds = &n
	}

	stream, err := uc.Typed.CoreV1().Pods(ns).GetLogs(name, opts).Stream(r.Context())
	if err != nil {
		writeKubeError(w, err)
		return
	}
	defer func() { _ = stream.Close() }()

	header := w.Header()
	header.Set("Content-Type", "text/plain; charset=utf-8")
	header.Set("Cache-Control", "no-store")
	header.Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)

	if !opts.Follow {
		_, _ = io.Copy(w, stream)
		return
	}

	controller := http.NewResponseController(w)
	if err := controller.Flush(); err != nil {
		return
	}
	buf := make([]byte, 32*1024)
	for {
		n, readErr := stream.Read(buf)
		if n > 0 {
			if _, writeErr := w.Write(buf[:n]); writeErr != nil {
				return
			}
			if flushErr := controller.Flush(); flushErr != nil {
				return
			}
		}
		if readErr != nil {
			if readErr != io.EOF && r.Context().Err() == nil {
				s.logger.Debug("log stream ended", "pod", name, "namespace", ns, "error", readErr)
			}
			return
		}
	}
}
