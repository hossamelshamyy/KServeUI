#!/usr/bin/env bash
# Copyright 2026 The KServe UI Authors
# SPDX-License-Identifier: MIT
#
# Checks that VERSION, the generated schema directory and the Helm chart
# appVersion all carry the same KServe version.
set -euo pipefail
cd "$(dirname "$0")/.."

version="$(tr -d '[:space:]' < VERSION)"
base="${version%%-*}"

if ! printf '%s' "$base" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "VERSION ($version) must start with a major.minor.patch KServe version" >&2
  exit 1
fi

if [ -d schemas/kserve ] && [ ! -d "schemas/kserve/$base" ]; then
  echo "schemas/kserve/$base is missing for VERSION $version" >&2
  exit 1
fi

if [ -f "schemas/kserve/$base/index.json" ] && ! grep -q "\"tag\": \"v$base\"" "schemas/kserve/$base/index.json"; then
  echo "schemas/kserve/$base was not generated from KServe v$base" >&2
  exit 1
fi

chart="config/helm/kserve-ui/Chart.yaml"
if [ -f "$chart" ]; then
  app="$(awk '/^appVersion:/ {gsub(/"/, "", $2); print $2}' "$chart")"
  if [ "$app" != "$base" ]; then
    echo "Chart.yaml appVersion ($app) does not match VERSION ($version)" >&2
    exit 1
  fi
fi

echo "version check ok: $version (KServe v$base)"
