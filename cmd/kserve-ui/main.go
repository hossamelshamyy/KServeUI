// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

// Command kserve-ui serves the KServe UI backend and the built web app.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/hossamelshamyy/KServeUI/internal/api"
	"github.com/hossamelshamyy/KServeUI/internal/config"
	"github.com/hossamelshamyy/KServeUI/internal/version"
)

const shutdownGrace = 10 * time.Second

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, nil)).With(
		"version", version.Version,
		"kserveVersion", version.KServeVersion,
	)

	cfg := config.Load()

	handler, err := api.NewRouter(api.Options{
		WebDir:           cfg.WebDir,
		Logger:           logger,
		Kubeconfig:       cfg.Kubeconfig,
		PrometheusURL:    cfg.PrometheusURL,
		PlaygroundTarget: cfg.PlaygroundTarget,
		KserveNamespace:  cfg.KserveNamespace,
		BasePath:         cfg.BasePath,
		Version:          version.Get(),
	})
	if err != nil {
		logger.Error("failed to initialise the server", "error", err)
		os.Exit(1)
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	errCh := make(chan error, 1)
	go func() {
		logger.Info("listening", "addr", srv.Addr, "webDir", cfg.WebDir, "kserveNamespace", cfg.KserveNamespace)
		errCh <- srv.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		if !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server failed", "error", err)
			os.Exit(1)
		}
	case <-ctx.Done():
		logger.Info("shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownGrace)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			logger.Error("shutdown failed", "error", err)
			os.Exit(1)
		}
	}
}
