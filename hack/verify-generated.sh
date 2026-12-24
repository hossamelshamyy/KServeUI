#!/usr/bin/env bash
# Copyright 2026 The KServe UI Authors
# SPDX-License-Identifier: MIT
#
# Regenerates generated artifacts into a temporary directory and fails when
# the committed files differ from what the generator produces.
set -euo pipefail
cd "$(dirname "$0")/.."

status=0
version="$(tr -d '[:space:]' < VERSION)"
base="${version%%-*}"
tag="v${base}"

if [ -d cmd/gen-crds ] && [ -d schemas/kserve ]; then
  if [ ! -d ".cache/kserve/$tag" ]; then
    ./hack/fetch-kserve.sh "$tag" >/dev/null
  fi
  out="$(mktemp -d)"
  trap 'rm -rf "$out"' EXIT
  go run ./cmd/gen-crds -out "$out" >/dev/null
  if ! diff -ru schemas/kserve "$out" >/dev/null 2>&1; then
    echo "schemas/kserve is out of date with its generator; run: make gen-crds" >&2
    diff -ru schemas/kserve "$out" >&2 || true
    status=1
  else
    echo "generated schemas are in sync"
  fi
else
  echo "verify-generated: no generated artifacts yet"
fi

if [ -x hack/gen-api.sh ] && [ -f api/openapi.yaml ]; then
  if ! ./hack/gen-api.sh --check; then
    echo "generated API client is out of date; run: make gen-api" >&2
    status=1
  else
    echo "generated API client is in sync"
  fi
fi

exit "$status"
