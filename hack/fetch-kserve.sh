#!/usr/bin/env bash
# Copyright 2026 The KServe UI Authors
# SPDX-License-Identifier: MIT
#
# Fetches the KServe source at a tag into a local directory using a sparse,
# blob-filtered clone. The KServe repository is too large to be used as a Go
# module (the module zip limit is 500 MB), so the CRDs and API types are read
# from this checkout instead.
#
# Usage: hack/fetch-kserve.sh [ref] [dest]
#   ref   defaults to v$(cat VERSION)
#   dest  defaults to .cache/kserve/<ref>
set -euo pipefail
cd "$(dirname "$0")/.."

ref="${1:-v$(tr -d '[:space:]' < VERSION)}"
dest="${2:-.cache/kserve/$ref}"
repo="https://github.com/kserve/kserve.git"

if [ -d "$dest/.git" ]; then
  echo "KServe source $ref is already in $dest ($(git -C "$dest" rev-parse --short HEAD))"
  exit 0
fi

mkdir -p "$(dirname "$dest")"
git clone --quiet --filter=blob:none --no-checkout --depth 1 --branch "$ref" "$repo" "$dest"
git -C "$dest" sparse-checkout set --no-cone \
  '/config/' \
  '/pkg/constants/' \
  '/pkg/apis/serving/' \
  '/pkg/openapi/' \
  '/pkg/controller/' \
  '/python/kserve/kserve/metrics.py' \
  '/test/e2e/'
git -C "$dest" checkout --quiet

echo "KServe source $ref is in $dest ($(git -C "$dest" rev-parse --short HEAD))"
