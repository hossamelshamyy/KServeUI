// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

package api

import "testing"

func TestParseDeploymentMode(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want string
	}{
		{"serverless", `{"defaultDeploymentMode": "Serverless"}`, "Serverless"},
		{"raw with spaces", `  {"defaultDeploymentMode":"RawDeployment"}  `, "RawDeployment"},
		{"empty", "", ""},
		{"invalid json", "{", ""},
		{"missing key", `{"other": "value"}`, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := parseDeploymentMode(tc.raw); got != tc.want {
				t.Fatalf("parseDeploymentMode(%q) = %q, want %q", tc.raw, got, tc.want)
			}
		})
	}
}
