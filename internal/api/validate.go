// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"sort"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"

	"github.com/hossamelshamyy/KServeUI/internal/auth"
)

type validateRequest struct {
	Group     string          `json:"group"`
	Version   string          `json:"version"`
	Resource  string          `json:"resource"`
	Namespace string          `json:"namespace"`
	Name      string          `json:"name"`
	Method    string          `json:"method"`
	Object    json.RawMessage `json:"object"`
}

type fieldError struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

type validateResult struct {
	Valid       bool           `json:"valid"`
	Object      map[string]any `json:"object,omitempty"`
	Message     string         `json:"message,omitempty"`
	FieldErrors []fieldError   `json:"fieldErrors,omitempty"`
}

var unknownFieldPattern = regexp.MustCompile(`unknown field "([^"]+)"`)

// handleValidate sends the object to the API server as a dry-run create or
// replace with strict field validation, and returns the server-applied object
// or the validation errors. It never persists anything.
func (s *Server) handleValidate(w http.ResponseWriter, r *http.Request, uc *auth.UserClients) {
	var req validateRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid validation request: "+err.Error())
		return
	}
	if req.Version == "" || req.Resource == "" || len(req.Object) == 0 {
		writeError(w, http.StatusBadRequest, "version, resource and object are required")
		return
	}
	if req.Method == "" {
		req.Method = http.MethodPost
	}
	if req.Method != http.MethodPost && req.Method != http.MethodPut {
		writeError(w, http.StatusBadRequest, "method must be POST or PUT")
		return
	}

	obj := &unstructured.Unstructured{}
	if _, _, err := unstructured.UnstructuredJSONScheme.Decode(req.Object, nil, obj); err != nil {
		writeError(w, http.StatusBadRequest, "invalid object: "+err.Error())
		return
	}

	group := req.Group
	if group == "core" {
		group = ""
	}
	gvr := schema.GroupVersionResource{Group: group, Version: req.Version, Resource: req.Resource}
	namespace := req.Namespace
	if namespace == "" {
		namespace = obj.GetNamespace()
	}
	if namespace != "" {
		obj.SetNamespace(namespace)
	}
	if req.Method == http.MethodPut {
		if req.Name == "" {
			writeError(w, http.StatusBadRequest, "name is required for method PUT")
			return
		}
		if obj.GetName() == "" {
			obj.SetName(req.Name)
		}
		if obj.GetName() != req.Name {
			writeError(w, http.StatusBadRequest, "object metadata.name does not match the request name")
			return
		}
	}

	ri := dynamicResource(uc, gvr, namespace)
	dryRun := []string{metav1.DryRunAll}

	var (
		result *unstructured.Unstructured
		err    error
	)
	if req.Method == http.MethodPut {
		result, err = ri.Update(r.Context(), obj, metav1.UpdateOptions{DryRun: dryRun, FieldValidation: metav1.FieldValidationStrict})
	} else {
		result, err = ri.Create(r.Context(), obj, metav1.CreateOptions{DryRun: dryRun, FieldValidation: metav1.FieldValidationStrict})
	}
	if err != nil {
		var apiStatus apierrors.APIStatus
		if errors.As(err, &apiStatus) {
			status := apiStatus.Status()
			writeJSON(w, http.StatusOK, validateResult{
				Valid:       false,
				Message:     status.Message,
				FieldErrors: fieldErrorsFromStatus(status),
			})
			return
		}
		writeKubeError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, validateResult{Valid: true, Object: result.Object})
}

// fieldErrorsFromStatus extracts field-specific errors from a Status. It uses
// details.causes when present and also parses strict decoding messages such as
// `unknown field "spec.unknownField"`.
func fieldErrorsFromStatus(status metav1.Status) []fieldError {
	seen := map[string]bool{}
	out := make([]fieldError, 0)
	add := func(field, message string) {
		field = stringsTrimDot(field)
		if field == "" || seen[field] {
			return
		}
		seen[field] = true
		out = append(out, fieldError{Field: field, Message: message})
	}

	if status.Details != nil {
		for _, cause := range status.Details.Causes {
			message := cause.Message
			if message == "" {
				message = status.Message
			}
			add(cause.Field, message)
		}
	}
	for _, match := range unknownFieldPattern.FindAllStringSubmatch(status.Message, -1) {
		if len(match) == 2 {
			add(match[1], "unknown field")
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Field < out[j].Field })
	return out
}

func stringsTrimDot(field string) string {
	for len(field) > 0 && (field[0] == '.' || field[0] == '/') {
		field = field[1:]
	}
	return field
}
