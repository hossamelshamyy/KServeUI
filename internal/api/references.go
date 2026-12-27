// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
	"github.com/hossamelshamyy/KServeUI/internal/references"
)

// handleReference resolves the options of a dynamic reference field.
// Query parameters: namespace, search, limit and dependent parents such as
// gateway, gatewayNamespace and configMap.
func (s *Server) handleReference(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	q := r.URL.Query()
	limit := references.DefaultLimit
	if raw := q.Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 {
			writeError(w, http.StatusBadRequest, "limit must be a positive integer")
			return
		}
		limit = parsed
	}
	id := r.PathValue("id")
	params := map[string]string{}
	for key, values := range q {
		if len(values) > 0 {
			params[key] = values[0]
		}
	}
	if s.opts.KserveNamespace != "" {
		params["systemNamespace"] = s.opts.KserveNamespace
	}
	result, err := s.references.Resolve(r.Context(), uc, id, q.Get("namespace"), q.Get("search"), limit, params)
	if err != nil {
		if errors.Is(err, references.ErrUnknown) {
			writeError(w, http.StatusNotFound, "unknown reference "+id)
			return
		}
		writeError(w, http.StatusInternalServerError, "resolve reference: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}
