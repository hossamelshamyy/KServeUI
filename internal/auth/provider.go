// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// Package auth builds Kubernetes clients that act as the logged-in user.
package auth

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"time"

	"k8s.io/client-go/dynamic"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/metadata"
	"k8s.io/client-go/rest"

	"github.com/hossamelshamyy/KServeUI/internal/kube"
)

// UserClients are the Kubernetes clients for one user token. Dynamic and
// typed clients share the same HTTP transport.
type UserClients struct {
	Dynamic  dynamic.Interface
	Typed    kubernetes.Interface
	Metadata metadata.Interface
}

type entry struct {
	dynamic    dynamic.Interface
	typed      kubernetes.Interface
	metadata   metadata.Interface
	httpClient *http.Client
	lastUsed   time.Time
}

// Provider creates and caches user clients. Entries are keyed by a hash of the
// token, so tokens are not kept in map keys, and idle entries are evicted.
type Provider struct {
	base    *rest.Config
	idleTTL time.Duration
	now     func() time.Time

	mu      sync.Mutex
	entries map[string]*entry
}

// NewProvider returns a Provider that authenticates against the API server
// described by base. idleTTL is how long an unused entry is kept.
func NewProvider(base *rest.Config, idleTTL time.Duration) *Provider {
	if idleTTL <= 0 {
		idleTTL = 15 * time.Minute
	}
	return &Provider{
		base:    kube.StripCredentials(base),
		idleTTL: idleTTL,
		now:     time.Now,
		entries: make(map[string]*entry),
	}
}

// ForToken returns the clients for a user token, creating them if needed.
func (p *Provider) ForToken(token string) (*UserClients, error) {
	if token == "" {
		return nil, errors.New("empty token")
	}
	sum := sha256.Sum256([]byte(token))
	key := hex.EncodeToString(sum[:])

	p.mu.Lock()
	defer p.mu.Unlock()

	now := p.now()
	p.evictLocked(now)
	if e, ok := p.entries[key]; ok {
		e.lastUsed = now
		return &UserClients{Dynamic: e.dynamic, Typed: e.typed, Metadata: e.metadata}, nil
	}

	cfg := kube.WithToken(p.base, token)
	httpClient, err := rest.HTTPClientFor(cfg)
	if err != nil {
		return nil, fmt.Errorf("build HTTP client: %w", err)
	}
	dyn, err := dynamic.NewForConfigAndClient(cfg, httpClient)
	if err != nil {
		return nil, fmt.Errorf("build dynamic client: %w", err)
	}
	typed, err := kubernetes.NewForConfigAndClient(cfg, httpClient)
	if err != nil {
		return nil, fmt.Errorf("build typed client: %w", err)
	}
	meta, err := metadata.NewForConfigAndClient(cfg, httpClient)
	if err != nil {
		return nil, fmt.Errorf("build metadata client: %w", err)
	}

	p.entries[key] = &entry{
		dynamic:    dyn,
		typed:      typed,
		metadata:   meta,
		httpClient: httpClient,
		lastUsed:   now,
	}
	return &UserClients{Dynamic: dyn, Typed: typed, Metadata: meta}, nil
}

// Size returns the number of cached client sets.
func (p *Provider) Size() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.entries)
}

func (p *Provider) evictLocked(now time.Time) {
	for key, e := range p.entries {
		if now.Sub(e.lastUsed) > p.idleTTL {
			delete(p.entries, key)
		}
	}
}
