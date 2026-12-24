// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// Package version exposes build-time version information.
package version

// Values are set at build time with -ldflags.
var (
	// Version is the KServe UI version, for example 0.21.0.
	Version = "dev"
	// KServeVersion is the KServe version this build targets, for example v0.21.0.
	KServeVersion = "v0.21.0"
)

// Info describes a build of KServe UI.
type Info struct {
	Version       string `json:"version"`
	KServeVersion string `json:"kserveVersion"`
}

// Get returns the build information.
func Get() Info {
	return Info{Version: Version, KServeVersion: KServeVersion}
}
