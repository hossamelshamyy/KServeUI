# KServe UI

[![CI](https://github.com/hossamelshamyy/KServeUI/actions/workflows/ci.yml/badge.svg)](https://github.com/hossamelshamyy/KServeUI/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-3371e3.svg)](LICENSE)
[![KServe](https://img.shields.io/badge/KServe-0.21-3371e3.svg)](https://github.com/kserve/kserve/tree/release-0.21)
[![Status: Beta](https://img.shields.io/badge/status-beta-orange.svg)](#beta-status)

> **Beta status:** KServe UI is currently beta software. Interfaces, charts and
> behaviour may change between releases; please report issues and avoid
> relying on it as the only way to manage production clusters.

KServe UI is a web interface for creating, maintaining and scaling
[KServe](https://kserve.github.io/website/) resources: `InferenceService`,
`LLMInferenceService`, `InferenceGraph`, runtimes, storage containers and the
resources they depend on.

Built for **KServe v0.21.0**. Every field, default and constraint comes from
the KServe source at the matching tag, and the UI acts as the signed-in user so
Kubernetes RBAC applies unchanged.

<!-- A screenshot of the dashboard will be added before the first release. -->

## Features

- **KServe-scoped dashboard** with actionable insights, KPI cards, pie/donut
  charts for model health, KServe-managed pod phases, event types and namespace
  CPU share, quota pressure bars, and optional Prometheus request-rate and
  latency trends. Unrelated cluster pods and events are excluded.
- **Local model cache**: a `/models/cache` page for LocalModelCache,
  LocalModelNamespaceCache, LocalModelNodeGroup and LocalModelNode with copy,
  storage and node status, plus a LocalModel node-group picker and starter
  templates for PersistentVolume and PersistentVolumeClaim specs.
- **Generic CRD browsing**: an `/crds` page lists every installed
  CustomResourceDefinition, with search and filters. Curated KServe-family CRDs
  have descriptions; other CRDs can be browsed and created/edited through YAML
  with dry-run validation.
- **EPP configuration builder**: build the inline EndpointPickerConfig for an
  LLMInferenceService (presets, plugins, request handling, flow control,
  scheduling profiles, data layer and YAML) with validation, a plain-language
  summary and an accessible request-flow preview.
- **Tiered dependency graph**: the Dependencies tab of a namespaced resource
  shows a React Flow graph organized into levels from the target KServe
  resource, through smaller KServe/Gateway CRDs, to native Kubernetes workloads
  and pods. It follows real references such as `HTTPRoute` backends into
  `InferencePool`/`Service`, `InferencePool` endpoint-picker Services, workload
  selectors and pod containers, with zoom/pan, minimap, inspector and an
  accessible table fallback.
- **Kernel Cache support**: when the cluster already provides the KServe v0.21
  KernelCache CRDs, a `/kernel-cache` page lists `KernelCache`,
  `KernelCacheCapture`, `KernelCacheNodeGroup` and `KernelCacheNode` resources
  with create/edit forms for the namespaced resources and read-only node
  reports. It is shown as not installed otherwise.
- **Reusable EPP configurations**: a sidebar page backed by
  `LLMInferenceServiceConfig` stores an EndpointPickerConfig once so multiple
  LLMInferenceServices can reference it through `spec.baseRefs`, instead of
  repeating the inline EPP configuration for every service.
- **Full-width layout**: the application uses the full width of the browser
  window after the sidebar, without the previous centered content column and
  large side margins.
- **Deployed models dashboard** (`/models`) listing every InferenceService and
  LLMInferenceService with status, ready pods, model format or URI and the CPU,
  memory and accelerators requested for each model, per namespace and against
  ResourceQuotas. When the user cannot list pods or nodes it shows estimates
  from the model specs and explains which permission is missing.
- **Safe workload topology edits**: LLMInferenceService has an explicit
  Single-node / Prefill-Decode topology control with prefill compatibility
  warnings, transition detection and **Clone as new service** or **Recreate
  workloads and apply** actions. Immutable-selector errors from controller
  workloads are explained with recovery actions instead of only a raw status
  message.
- **Placement and hardware requirements**: choose a node, GPU model, node
  labels and tolerations from live cluster suggestions in InferenceService and
  LLMInferenceService forms, including the prefill workload. Optional dropdown
  and combobox values can be cleared back to empty.
- **Dependent autocomplete** for configuration values: gateway namespace and
  listener section name, scheduler ConfigMap keys, namespaces and the existing
  base configuration, Gateway, HTTPRoute and InferencePool references.
- **Starter templates** for JSON fields such as prefill/main pod templates,
  worker pods, HTTPRoute spec and InferencePool spec, with a confirmation
  before replacing existing JSON.
- **Descriptions and tooltips** for every KServe resource, form field and
  selectable option, falling back to schema metadata when no curated text
  exists.
- **Reliable first login**: create actions are enabled immediately after the
  first sign-in for the selected namespace without needing a page refresh.
- **Autocomplete** in the namespace filter, every resource namespace field and
  every dynamic reference field (gateways, service accounts, model formats,
  runtimes, configuration, secrets and the rest), with keyboard navigation and
  typed values that are not in the list. Large namespaces are searched on the
  server after the first page.
- **Sign-in that persists across tabs** with "Keep me signed in on this
  device": the token is kept in this browser's storage so a new tab or a
  reopened browser stays signed in until sign-out; unchecking keeps the token
  in the current tab only. Signing out in one tab signs out every tab.
- **Browse every KServe resource** (all 12 CRDs in `serving.kserve.io`) and the
  related Gateway API, autoscaling, workload and cluster resources, with live
  updates over Server-Sent Events.
- **Detail views** with status conditions, summary, spec, YAML, events,
  workloads KServe created and their pods, and streaming container logs.
- **Create and edit** with schema-driven forms generated from the KServe CRDs,
  a synced YAML editor, browser validation and server-side dry-run validation
  (`fieldValidation=Strict`) before anything is written. Unknown fields are
  preserved when editing.
- **Wizards** for `InferenceService` and `LLMInferenceService`; generated forms
  for every other kind.
- **Dynamic reference fields** loaded for the chosen namespace: model formats
  supported by the installed runtimes, serving runtimes, service accounts,
  secrets, ConfigMaps, PVCs, InferenceServices, InferenceGraphs,
  LLMInferenceServiceConfigs, Gateways, HTTPRoutes, InferencePools and storage
  containers. Sources the user may not list fall back to free text and are
  named in a hint.
- **Accelerator picker** showing GPU types, allocatable, allocated and free
  capacity per node from the cluster, DRA device classes, namespace quota
  warnings, taint hints, and writing `limits`/`requests` for the chosen
  resource.
- **Actions**: scale, canary traffic split, rollout restart, edit, clone,
  download YAML and delete. Actions the user may not perform are disabled and
  the missing permission is named.
- **Inference playground** to send test requests (`v1` predict, `v2` infer,
  explain, model health; OpenAI-compatible paths for LLM services) to a
  deployed service.
- **Prometheus metrics** charts (request rate, average and p95 latency) using
  the KServe request histograms, with an offer to add the two metrics
  annotations when they are missing.
- **RBAC-aware** everywhere: the UI has no cluster permissions of its own.
- Light and dark themes using the colours, typography and card style of the
  KServe documentation site, with accessibility checks in the test suite.

## Compatibility

The KServe UI version matches the KServe version it is built from. Releases are
tag-triggered, but release artifacts are only published for tags whose commit is
reachable from `main`.

| KServe UI      | KServe   |
| -------------- | -------- |
| `0.21.0-ui.7`  | `0.21.0` |
| `0.21.0-ui.6`  | `0.21.0` |
| `0.21.0-ui.5`  | `0.21.0` |
| `0.21.0-ui.4`  | `0.21.0` |
| `0.21.0-ui.3`  | `0.21.0` |
| `0.21.0-ui.2`  | `0.21.0` |
| `0.21.x`       | `0.21.x` |

## Quick start

### Local development

Prerequisites:

- Go 1.26.8 or newer
- Node.js 22 LTS or newer (see `.nvmrc`) and npm
- Docker and [kind](https://kind.sigs.k8s.io/) for a local cluster
- `kubectl` and `helm`

```bash
git clone https://github.com/hossamelshamyy/KServeUI.git
cd kserve-ui
make dev
```

`make dev` builds the web app and starts the backend on
<http://localhost:8080>. To create a cluster with KServe v0.21.0 installed in
Standard (RawDeployment) mode on kind, including the LocalModel cache addon and
its node agent, run `make dev-cluster`; it sets the current kubectl context to
the new cluster. Set `KSERVE_UI_INSTALL_LOCALMODEL=false` to skip the addon.

Create a token for the login page, for example:

```bash
kubectl create namespace demo
kubectl create serviceaccount demo-sa -n demo
kubectl create clusterrolebinding demo-admin --clusterrole=cluster-admin --serviceaccount=demo:demo-sa
kubectl create token demo-sa -n demo
```

### Kubernetes

Install the released chart:

```bash
helm install kserve-ui oci://ghcr.io/hossamelshamyy/kserveui/charts/kserve-ui --version 0.21.0-ui.7 \
  --namespace kserve-ui --create-namespace
kubectl -n kserve-ui port-forward svc/kserve-ui 8080:80
```

Or install from source with kustomize:

```bash
kubectl apply -k config/default
```

Both require an existing KServe `v0.21.x` installation in the cluster. The
chart's values include `config.prometheusURL` (metrics charts),
`config.playgroundTarget` (address the playground connects to when service
URLs are not reachable from the backend) and `ingress.enabled`.

## Configuration

| Environment variable          | Default                                  | Purpose                                                                    |
| ----------------------------- | ---------------------------------------- | -------------------------------------------------------------------------- |
| `KSERVE_UI_PORT`              | `8080`                                   | Port the backend listens on                                                |
| `KSERVE_UI_WEB_DIR`           | `web/dist`                               | Directory with the built web app                                           |
| `KSERVE_UI_KUBECONFIG`        | in-cluster config, then `~/.kube/config` | Where the backend finds the API server address and CA                      |
| `KSERVE_UI_PROMETHEUS_URL`    | unset                                    | Prometheus base URL; metrics charts are hidden when unset                  |
| `KSERVE_UI_PLAYGROUND_TARGET` | unset                                    | Address the playground connects to instead of the host in the service URL  |
| `KSERVE_UI_BASE_PATH`         | `/`                                      | Serve the UI under a sub-path                                              |
| `KSERVE_UI_KSERVE_NAMESPACE`  | `kserve`                                 | Namespace that holds the KServe controller and its configuration ConfigMap |

## Development and tests

```bash
make help            # list every target
make verify          # formatting, licence headers, lint, unit and integration tests, version and generated-file checks, build
make test-backend    # Go tests including envtest against the real KServe v0.21.0 CRDs
make test-frontend   # Vitest unit and accessibility tests
make fetch-kserve    # fetch the pinned KServe source into .cache/kserve/v0.21.0
make gen-crds        # regenerate schemas/kserve/0.21.0 from the KServe CRDs
make gen-api         # regenerate the TypeScript API types from api/openapi.yaml
make dev-cluster     # kind cluster with KServe v0.21.0 (Standard mode)
make e2e             # Playwright suite (needs a running UI and a cluster; see below)
```

`make verify` fetches the pinned KServe source on first use if it is not cached.
Backend tests need `setup-envtest` (the Makefile uses it when present;
`KUBEBUILDER_ASSETS` is honoured) and download the Kubernetes 1.36.2 test
binaries.

End-to-end tests live in `tests/e2e` (Playwright). With the dev cluster
running and the backend started on port 8080:

```bash
kubectl create token demo-sa -n demo > /tmp/token
npm ci --prefix tests/e2e
npx --prefix tests/e2e playwright install chromium
KSERVE_UI_URL=http://127.0.0.1:8080 KSERVE_UI_TOKEN="$(cat /tmp/token)" make e2e
```

More detail is in [CONTRIBUTING.md](CONTRIBUTING.md) and the
[developer guide](docs/developer-guide.md).

## Contributing

Contributions of every size are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md)
and our [Code of Conduct](CODE_OF_CONDUCT.md) first. Good entry points are
issues labelled `good first issue` and `help wanted`.

- [Architecture](docs/architecture.md)
- [Developer guide](docs/developer-guide.md)
- [Release process](docs/release.md)
- [Governance](GOVERNANCE.md)
- [Security policy](SECURITY.md)
- [Support](SUPPORT.md)

## Licence

[MIT](LICENSE). The generated KServe schemas are derived from KServe, which is
Apache-2.0 licensed; see [NOTICE](NOTICE) for third-party attribution.

## Trademarks

KServe UI is an independent community project. It is not affiliated with,
endorsed by or sponsored by KServe, the Cloud Native Computing Foundation
(CNCF) or LF Projects, LLC. KServe is a project of LF Projects, LLC. This
project does not use the KServe logo.
