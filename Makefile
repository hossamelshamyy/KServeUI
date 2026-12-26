# KServe UI — development entry points. Run `make help` for the target list.

SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help

VERSION := $(shell tr -d '[:space:]' < VERSION)
BASE_VERSION := $(shell tr -d '[:space:]' < VERSION | sed 's/-.*//')
KSERVE_VERSION := v$(BASE_VERSION)
LH := github.com/hossamelshamyy/KServeUI/internal/version
GO_PACKAGES := ./cmd/... ./internal/... ./tests/integration/...
ENVTEST_K8S_VERSION := 1.36.2
KUBEBUILDER_ASSETS ?= $(shell command -v setup-envtest >/dev/null 2>&1 && setup-envtest use $(ENVTEST_K8S_VERSION) -p path 2>/dev/null)
LDFLAGS := -X $(LH).Version=$(VERSION) -X $(LH).KServeVersion=$(KSERVE_VERSION)
BIN := bin/kserve-ui
WEB_DIR := web
WEB_DIST := $(WEB_DIR)/dist
NPM := npm --prefix $(WEB_DIR)

.PHONY: help dev build web-build test test-backend test-frontend lint lint-backend lint-frontend \
	fmt fmt-check verify verify-version verify-gen license-check fetch-kserve gen-crds gen-api kserve-bump \
	docker-build e2e dev-cluster clean

help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

dev: web-build ## Build the web app and run the backend locally
	@echo "Listening on http://localhost:$${KSERVE_UI_PORT:-8080}"
	go run -ldflags "$(LDFLAGS)" ./cmd/kserve-ui

build: web-build ## Build the web app and the kserve-ui binary
	mkdir -p bin
	CGO_ENABLED=0 go build -trimpath -ldflags "$(LDFLAGS)" -o $(BIN) ./cmd/kserve-ui

web-build: ## Install web dependencies when missing and build the web app
	@[ -d $(WEB_DIR)/node_modules ] || $(NPM) ci
	$(NPM) run build

test: test-backend test-frontend ## Run all tests

test-backend: ## Run Go tests with the race detector (uses envtest)
	KUBEBUILDER_ASSETS="$(KUBEBUILDER_ASSETS)" go test -race $(GO_PACKAGES)

test-frontend: ## Run web unit tests with coverage
	@[ -d $(WEB_DIR)/node_modules ] || $(NPM) ci
	$(NPM) run test:coverage

lint: lint-backend lint-frontend ## Lint everything

lint-backend: ## Run go vet and golangci-lint
	go vet $(GO_PACKAGES)
	golangci-lint run $(GO_PACKAGES)

lint-frontend: ## Run ESLint over the web app
	@[ -d $(WEB_DIR)/node_modules ] || $(NPM) ci
	$(NPM) run lint

fmt: ## Format Go and web sources
	gofmt -w cmd internal tests/integration
	$(NPM) run format

fmt-check: ## Check formatting without changing files
	@out=$$(gofmt -l cmd internal tests/integration); if [ -n "$$out" ]; then echo "gofmt is needed for:"; echo "$$out"; exit 1; fi
	@[ -d $(WEB_DIR)/node_modules ] || $(NPM) ci
	$(NPM) run format:check

verify: fmt-check license-check lint test verify-version verify-gen build ## Run every check CI runs on a pull request

verify-version: ## Check that VERSION, the generated schemas and the chart version agree
	./hack/verify-version.sh

verify-gen: ## Check that generated files are in sync with their generators
	./hack/verify-generated.sh

license-check: ## Check copyright and SPDX headers on source files
	./hack/check-license.sh

fetch-kserve: ## Fetch the pinned KServe source into .cache/kserve/ (sparse checkout)
	./hack/fetch-kserve.sh

gen-crds: ## Generate the embedded KServe CRD schemas from the pinned source
	@[ -d ".cache/kserve/$(KSERVE_VERSION)" ] || ./hack/fetch-kserve.sh
	go run ./cmd/gen-crds

gen-api: ## Generate the TypeScript API client from api/openapi.yaml
	./hack/gen-api.sh

kserve-bump: ## Bump the pinned KServe version: make kserve-bump REF=vX.Y.Z
	@if [ -z "$(REF)" ]; then echo "usage: make kserve-bump REF=vX.Y.Z"; exit 1; fi
	@if [ -x hack/kserve-bump.sh ]; then ./hack/kserve-bump.sh "$(REF)"; else echo "kserve-bump is planned for milestone M2"; exit 1; fi

docker-build: ## Build the container image
	docker build -t kserve-ui:dev .

e2e: ## Run the end-to-end test suite
	@if [ -f tests/e2e/package.json ]; then npm --prefix tests/e2e test; else echo "e2e is planned for milestone M6"; exit 1; fi

dev-cluster: ## Create a kind cluster with KServe v0.21.0 installed
	@if [ -x hack/dev-cluster.sh ]; then ./hack/dev-cluster.sh; else echo "dev-cluster is planned for milestone M1"; exit 1; fi

clean: ## Remove build outputs
	rm -rf bin $(WEB_DIST) web/coverage
