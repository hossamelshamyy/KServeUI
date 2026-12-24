// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// Package config loads the backend configuration from environment variables.
package config

import "os"

// Config holds the runtime configuration of the server.
type Config struct {
	Port             string
	WebDir           string
	Kubeconfig       string
	PrometheusURL    string
	PlaygroundTarget string
	BasePath         string
	KserveNamespace  string
}

// Load reads the configuration from the environment, applying defaults.
func Load() Config {
	return Config{
		Port:             envOr("KSERVE_UI_PORT", "8080"),
		WebDir:           envOr("KSERVE_UI_WEB_DIR", "web/dist"),
		Kubeconfig:       os.Getenv("KSERVE_UI_KUBECONFIG"),
		PrometheusURL:    os.Getenv("KSERVE_UI_PROMETHEUS_URL"),
		PlaygroundTarget: os.Getenv("KSERVE_UI_PLAYGROUND_TARGET"),
		BasePath:         envOr("KSERVE_UI_BASE_PATH", "/"),
		KserveNamespace:  envOr("KSERVE_UI_KSERVE_NAMESPACE", "kserve"),
	}
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
