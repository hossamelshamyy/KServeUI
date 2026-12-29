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
#   KSERVE_UI_INSTALL_LOCALMODEL  Install the KServe LocalModel cache
#                            controller and CRDs (default: true)
set -euo pipefail
cd "$(dirname "$0")/.."

cluster="${KIND_CLUSTER_NAME:-kserve-ui-dev}"
version="$(tr -d '[:space:]' < VERSION)"
version="${version%%-*}"
mode="${KSERVE_DEPLOYMENT_MODE:-Standard}"
install_localmodel="${KSERVE_UI_INSTALL_LOCALMODEL:-true}"
installer="https://github.com/kserve/kserve/releases/download/v${version}/kserve-standard-mode-full-install-with-manifests.sh"
localmodel_installer="https://github.com/kserve/kserve/releases/download/v${version}/localmodel-full-install-with-manifests.sh"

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

if [ "$install_localmodel" = "true" ]; then
  echo "Downloading the KServe v${version} LocalModel installer"
  curl -fsSL "$localmodel_installer" -o "$tmp/install-localmodel.sh"
  chmod +x "$tmp/install-localmodel.sh"
  "$tmp/install-localmodel.sh"
  kubectl wait --for=condition=Available deployment/kserve-localmodel-controller-manager -n kserve --timeout=300s
  kubectl get crd localmodelcaches.serving.kserve.io localmodelnamespacecaches.serving.kserve.io localmodelnodegroups.serving.kserve.io localmodelnodes.serving.kserve.io >/dev/null
  # The node agent only runs on nodes selected by this label. Label the kind
  # node so the development cluster has an active cache node.
  first_node="$(kubectl get nodes -o jsonpath='{.items[0].metadata.name}')"
  kubectl label node "$first_node" kserve/localmodel=worker --overwrite >/dev/null
  kubectl -n kserve rollout status daemonset/kserve-localmodelnode-agent --timeout=300s
  echo "LocalModel cache controller, CRDs and node agent are ready"
elif [ "$install_localmodel" = "false" ]; then
  echo "Skipping LocalModel cache installation (KSERVE_UI_INSTALL_LOCALMODEL=false)"
else
  echo "KSERVE_UI_INSTALL_LOCALMODEL must be true or false" >&2
  exit 1
fi

echo "KServe v${version} (${mode}) is ready in kind cluster ${cluster}"
echo "Point the backend at it with: kubectl config use-context kind-${cluster} && make dev"
