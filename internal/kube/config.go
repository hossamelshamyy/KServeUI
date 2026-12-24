// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// Package kube resolves the connection details of the Kubernetes API server.
package kube

import (
	"fmt"

	"k8s.io/client-go/rest"
	"k8s.io/client-go/tools/clientcmd"
)

// LoadConfig returns the base rest.Config the backend uses to find the API
// server address and certificate authority. Credentials in this config are
// never used to talk to the cluster: every request carries the logged-in
// user's token instead.
func LoadConfig(kubeconfig string) (*rest.Config, error) {
	if kubeconfig != "" {
		cfg, err := clientcmd.BuildConfigFromFlags("", kubeconfig)
		if err != nil {
			return nil, fmt.Errorf("load kubeconfig %q: %w", kubeconfig, err)
		}
		return StripCredentials(cfg), nil
	}
	if cfg, err := rest.InClusterConfig(); err == nil {
		return StripCredentials(cfg), nil
	}
	rules := clientcmd.NewDefaultClientConfigLoadingRules()
	cfg, err := clientcmd.NewNonInteractiveDeferredLoadingClientConfig(rules, &clientcmd.ConfigOverrides{}).ClientConfig()
	if err != nil {
		return nil, fmt.Errorf("no in-cluster configuration and no readable kubeconfig: %w", err)
	}
	return StripCredentials(cfg), nil
}

// StripCredentials returns a copy of cfg without any user credentials, keeping
// the server address, certificate authority and TLS settings.
func StripCredentials(cfg *rest.Config) *rest.Config {
	c := rest.CopyConfig(cfg)
	c.BearerToken = ""
	c.BearerTokenFile = ""
	c.Username = ""
	c.Password = ""
	c.CertData = nil
	c.CertFile = ""
	c.KeyData = nil
	c.KeyFile = ""
	c.AuthProvider = nil
	c.ExecProvider = nil
	return c
}

// WithToken returns a copy of base that authenticates with the given token
// and nothing else.
func WithToken(base *rest.Config, token string) *rest.Config {
	c := StripCredentials(base)
	c.BearerToken = token
	return c
}
