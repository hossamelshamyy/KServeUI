#!/usr/bin/env bash
# Copyright 2026 The KServe UI Authors
# SPDX-License-Identifier: MIT
#
# Creates a kind cluster and installs the pinned KServe release in Standard
# (RawDeployment) mode using the official release installer.
#
# Environment:
#   KIND_CLUSTER_NAME        kind cluster name (default: kserve-ui-dev)
#   KSERVE_DEPLOYMENT_MODE   Standard or RawDeployment (default: Standard)
set -euo pipefail
cd "$(dirname "$0")/.."

cluster="${KIND_CLUSTER_NAME:-kserve-ui-dev}"
version="$(tr -d '[:space:]' < VERSION)"
version="${version%%-*}"
mode="${KSERVE_DEPLOYMENT_MODE:-Standard}"
installer="https://github.com/kserve/kserve/releases/download/v${version}/kserve-standard-mode-full-install-with-manifests.sh"

for tool in kind kubectl helm; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "$tool is required to create the development cluster" >&2
    exit 1
  fi
done

if kind get clusters 2>/dev/null | grep -qx "$cluster"; then
  echo "kind cluster $cluster already exists"
else
  kind create cluster --name "$cluster" --wait 120s
fi
kubectl config use-context "kind-$cluster" >/dev/null

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

echo "Downloading the KServe v${version} installer"
curl -fsSL "$installer" -o "$tmp/install-kserve.sh"
chmod +x "$tmp/install-kserve.sh"

DEPLOYMENT_MODE="$mode" "$tmp/install-kserve.sh"

kubectl wait --for=condition=Available deployment/kserve-controller-manager -n kserve --timeout=300s
echo "KServe v${version} (${mode}) is ready in kind cluster ${cluster}"
echo "Point the backend at it with: kubectl config use-context kind-${cluster} && make dev"
