// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import (
	"testing"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
)

func TestFieldErrorsFromStatus(t *testing.T) {
	status := metav1.Status{
		Message: `InferenceService in version "v1beta1" cannot be handled as a InferenceService: strict decoding error: unknown field "spec.unknownField", unknown field "spec.predictor.model.storageURI"`,
		Details: &metav1.StatusDetails{
			Causes: []metav1.StatusCause{
				{Type: metav1.CauseTypeFieldValueInvalid, Field: "spec.predictor.minReplicas", Message: "must be greater than or equal to 0"},
			},
		},
	}
	got := fieldErrorsFromStatus(status)
	if len(got) != 3 {
		t.Fatalf("got %d field errors (%+v), want 3", len(got), got)
	}
	fields := map[string]string{}
	for _, item := range got {
		fields[item.Field] = item.Message
	}
	if fields["spec.predictor.minReplicas"] != "must be greater than or equal to 0" {
		t.Errorf("cause field missing: %+v", fields)
	}
	if fields["spec.unknownField"] != "unknown field" {
		t.Errorf("unknown field missing: %+v", fields)
	}
	if fields["spec.predictor.model.storageURI"] != "unknown field" {
		t.Errorf("unknown field from message missing: %+v", fields)
	}

	// Leading dots and slashes are trimmed, and duplicates collapse.
	got = fieldErrorsFromStatus(metav1.Status{
		Message: `unknown field "spec.x"`,
		Details: &metav1.StatusDetails{Causes: []metav1.StatusCause{{Field: ".spec.x", Message: "bad"}}},
	})
	if len(got) != 1 || got[0].Field != "spec.x" || got[0].Message != "bad" {
		t.Errorf("dedupe = %+v", got)
	}
}
