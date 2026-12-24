#!/usr/bin/env bash
# Copyright 2026 The KServe UI Authors
# SPDX-License-Identifier: MIT
#
# Generates the TypeScript API types from api/openapi.yaml.
# With --check, compares against the committed file and fails on drift.
set -euo pipefail
cd "$(dirname "$0")/.."

out="web/src/api/generated/schema.d.ts"

if [ "${1:-}" = "--check" ]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  ( cd web && npx openapi-typescript ../api/openapi.yaml --output "$tmp/schema.d.ts" >/dev/null )
  if ! diff -u "$out" "$tmp/schema.d.ts"; then
    echo "web/src/api/generated/schema.d.ts is out of date; run: make gen-api" >&2
    exit 1
  fi
  exit 0
fi

mkdir -p "$(dirname "$out")"
( cd web && npx openapi-typescript ../api/openapi.yaml --output src/api/generated/schema.d.ts >/dev/null )
echo "generated $out"
