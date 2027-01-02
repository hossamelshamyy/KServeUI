# Changelog

All notable changes to KServe UI are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to the KServe version it targets: KServe UI `0.21.x`
is built from KServe `0.21.x`.

## [Unreleased]

## [0.21.0-ui.7] - 2027-01-02

UI-only release targeting KServe v0.21.0. **Beta status**: this is a beta
release; interfaces and behaviour may change between releases.

### Added

- **Kernel Cache resources**: added generated schemas and catalog entries for
  the four KServe v0.21 KernelCache CRDs (`KernelCache`, `KernelCacheCapture`,
  `KernelCacheNodeGroup`, `KernelCacheNode`) from the pinned
  `install/v0.21.0/kserve.yaml` manifest. A new `/kernel-cache` page shows
  caches, captures, node groups and node reports, with create/edit forms for
  the namespaced resources, reference selectors and a read-only node view. The
  feature is supported only when the cluster already has KernelCache CRDs;
  cluster checks and an explanatory empty state cover clusters without them.
- **Reusable EPP configurations**: a new sidebar page backed by
  `LLMInferenceServiceConfig` lets users create one reusable inline
  EndpointPickerConfig and reference it from multiple LLMInferenceServices
  through `spec.baseRefs`. The form reuses the EPP builder, marks reusable
  configurations with a label, warns when an EPP config is missing and labels
  reusable entries in the base-config reference dropdown.

### Changed

- **Tiered dependency graph**: graph nodes now carry a semantic tier
  (target → KServe CRDs → Gateway/routing CRDs → native Kubernetes resources →
  pods). The backend adds `HTTPRoute` backendRef, `InferencePool`
  endpointPickerRef and related reference edges and fetches the referenced
  Services/Pools. The React Flow layout groups nodes into tier columns and the
  view includes a level legend.
- **KServe-only dashboard data**: pod phases, readiness/restarts and resource
  allocations now include only KServe-managed pods (InferenceService,
  InferenceGraph, LLMInferenceService and KServe workload labels). Events are
  filtered to KServe resources and their managed pods, recent dashboard events
  are returned by the overview endpoint, and KernelCache/LocalModel/Serving
  runtime resources are included in resource health.
- Updated README, changelog, OpenAPI schemas and generated API client.

## [0.21.0-ui.6] - 2027-01-02

UI-only release targeting KServe v0.21.0. **Beta status**: this is a beta
release; interfaces and behaviour may change between releases.

### Changed

- **Dependency graph replaces the previous assembly view**: removed the old
  WebGL rendering stack and Assembly tab. The new
  **Dependencies** tab uses React Flow to show the target resource and the CRDs
  and resources it depends on in a layered, interactive graph with controls, a
  minimap, edge labels, a node inspector and an accessible table fallback.
- **Full-width layout**: removed the centered `max-w-content` content column so
  pages use the full width after the sidebar.
- **Dashboard overflow fixes**: donut-chart legends and bar-list labels/details
  now wrap and constrain correctly inside their cards, preventing long resource
  names, quota labels and allocation stats from overflowing.
- **Main-only releases**: tag-triggered releases now verify that the tag commit
  is reachable from `origin/main` before building or publishing any binary,
  image, chart or GitHub release. Releases from branch-only tags fail early.
- **Documentation**: updated the developer guide, README, OpenAPI descriptions
  and release notes to describe the dependency graph instead of the removed
  assembly view.

## [0.21.0-ui.5] - 2026-12-29

UI-only release targeting KServe v0.21.0. **Beta status**: this is a beta
release; interfaces and behaviour may change between releases.

### Added

- **LocalModel cache tooling**: `make dev-cluster` now installs the official
  KServe v0.21 LocalModel addon (controller, node agent and the four LocalModel
  CRDs) and labels the first node for the agent. Cluster checks report the
  addon, its controller and node agent. A new **Model cache** page
  (`/models/cache`) summarises ready caches, copies, storage and nodes and
  lists `LocalModelCache`, `LocalModelNamespaceCache`, `LocalModelNodeGroup`
  and `LocalModelNode`. `LocalModelCache.spec.nodeGroups` is a reference-array
  picker fed by existing node groups, the LocalModel forms use a guided
  two-step wizard, and the LocalModelNodeGroup JSON fields have validated
  PersistentVolumeClaim and local PersistentVolume starter templates.
- **All CRDs and YAML-only CRD forms**: new endpoints `GET /api/v1/cluster/crds`
  and expanded discovery expose every installed CustomResourceDefinition. A new
  **All CRDs** page (`/crds`) has search, API group and scope filters. The
  curated catalog now also includes Gateway API (`GRPCRoute`, `TLSRoute`,
  `ReferenceGrant`, `ListenerSet`), llm-d (`InferenceObjective`,
  `InferenceModelRewrite`) and workload entries with descriptions. CRDs
  without an embedded schema are browsed, listed and created/edited/cloned via
  a YAML-only form with server-side dry-run and strict field validation plus
  RBAC hints.
- **EndpointPickerConfig (EPP) builder**: LLMInferenceService and
  LLMInferenceServiceConfig routing forms now edit
  `spec.router.scheduler.config.inline`. The builder covers presets (KServe
  single-profile, KServe P/D, prefix-cache, flow control and empty), plugins,
  feature gates, request handling, flow control, scheduling profiles,
  data layer and YAML, preserving unknown fields. It validates plugin/profile
  references, pickers and weights and shows a plain-language summary plus an
  accessible request-flow diagram.
- **Resource dependency data**: new endpoint
  `GET /api/v1/owned/{group}/{version}/{resource}/{namespace}/{name}/graph`
  returns nodes (with pod containers) and typed edges for owned/referenced
  workloads, pods, services, routes, gateways, inference routing, autoscalers,
  configs and pools.
- **Richer dashboards**: new endpoint `GET /api/v1/dashboard/overview`
  aggregates resource health, pod phases and restarts, event types/reasons,
  LocalModel cache readiness, ResourceQuota pressure and prioritised insights.
  The dashboard now shows insight alerts, KPI cards and donut/bar charts for
  model health, pod phases, event types/reasons, CPU allocation by namespace,
  cluster utilisation, quota pressure and per-kind health, plus optional
  Prometheus request-rate and p95 latency trends. The Deployed models page adds
  model health and kind donuts, top CPU consumers, CPU allocation share and
  key insights.
- **Tests and docs**: unit tests for dependent reference arrays, LocalModel
  starters, CRD browsing, generic YAML forms, EPP validation/summary, graph
  relationships, dashboard aggregation and charts; integration coverage for the
  new endpoints; and five new Playwright scenarios (dashboard charts, generic
  CRD creation, EPP preview/save, dependency graph and LocalModel node-group
  creation).

## [0.21.0-ui.4] - 2026-12-27

UI-only release targeting KServe v0.21.0. **Beta status**: this is a beta
release; interfaces and behaviour may change between releases.

### Fixed

- **LLMInferenceServiceConfig dropdown**: `spec.baseRefs[].name` now lists
  configs from the service namespace and falls back to the `kserve` system
  namespace, matching KServe's lookup order. Built-in configs such as
  `kserve-config-llm-template` are selectable from a dropdown instead of
  falling back to free text when the service namespace has no configs.

## [0.21.0-ui.3] - 2026-12-27

UI-only release targeting KServe v0.21.0. **Beta status**: this is a beta
release; interfaces and behaviour may change between releases.

### Added

- **Dependent configuration autocomplete**: new reference sources `namespaces`,
  `gatewaySections` and `configMapKeys`. Gateway namespace, gateway listener
  section name and scheduler ConfigMap key fields now filter from the selected
  parent object; weak/invalid child selections are cleared when a parent
  changes, and missing parents explain what to select first.
- **Starter templates** for JSON fields: prefill/main pod templates, prefill
  worker and worker pods, HTTPRoute spec and InferencePool spec. Existing JSON
  is never replaced without confirmation, and every starter is validated
  against the generated schema.
- **Descriptions and tooltips**: the catalog now carries a description for
  every KServe resource, shown in the sidebar, list, detail and form pages.
  Every form field has an accessible info tooltip (curated help or schema
  metadata: path, type, required/default/enum/pattern), and every selectable
  option has a description or an "Allowed value" fallback.
- **First-login permission fix**: `login` now verifies rules for the selected
  namespace instead of the default namespace; `rulesStatus` makes loading
  visible and `ResourceListPage` retries the rules review for its target
  namespace, so Create is not left disabled until a refresh.

## [0.21.0-ui.2] - 2026-12-24

UI-only release targeting KServe v0.21.0. **Beta status**: this is a beta
release; interfaces and behaviour may change between releases.

### Added

- **Safe LLMInferenceService topology edits**: the normal workload form now has
  an explicit **Workload topology** control (Single-node or Prefill/Decode
  disaggregated). The bare `spec.prefill.replicas` field is gone from the
  normal workload section; prefill replicas, pod template, worker template and
  scaling fields appear only in Prefill/Decode mode.
- **Prefill compatibility warnings** for CPU-only clusters, the CUDA default
  prefill preset, missing templates/base configurations and extended-resource
  requests that exceed cluster capacity or free resources.
- **Topology transition guard**: editing an existing LLMInferenceService
  between single-node and P/D (or adding/removing a multi-node worker) detects
  the transition, explains that controller-owned Deployment selectors are
  immutable, and replaces plain save with **Clone as new service** or
  **Recreate workloads and apply**.
- **Generic workload recreation endpoint**
  `POST /api/v1/resources/{group}/{version}/{resource}/{namespace}/{name}/recreate-workloads`:
  dry-runs the edit with strict validation, verifies ownership of every
  Deployment/StatefulSet/LeaderWorkerSet before deleting it, returns per-workload
  warnings, and lets KServe recreate workloads with the correct selectors.
- **Immutable-selector remediation**: Kubernetes immutable-selector errors are
  explained with recovery actions on the detail page and Events tab.
- **Clearable selections**: comboboxes have an inline clear button and
  Backspace/Delete clearing; optional native selects have a **None** option and
  keyboard clearing; accelerators have an explicit **Remove accelerator**
  action.
- **Placement and hardware editor**: new `GET /api/v1/cluster/placement`
  endpoint returning nodes, node labels with observed values, taints and
  allocatable resources. The form editor adds Node, GPU model, node-label rows
  with key/value autocomplete and toleration rows from cluster taints for
  InferenceService, LLMInferenceService and LLMInferenceServiceConfig.
- **Version suffix support** across the Makefile, KServe fetch/generation
  scripts, container build and release workflow, so UI-only releases such as
  `0.21.0-ui.2` keep the KServe pin, schemas and KServe version at `v0.21.0`.

## [0.21.0] - 2026-12-24

First release, targeting KServe v0.21.0. `VERSION` is `0.21.0`; the release
tag is created by a maintainer following [docs/release.md](docs/release.md).

### Added

- **Backend (Go)**: token pass-through authentication (every request to the
  cluster uses the signed-in user's token; the backend has no RBAC of its own),
  per-user Kubernetes clients with a transport cache, and REST endpoints for
  configuration, token verification (`SelfSubjectReview` +
  `SelfSubjectRulesReview`), version detection, discovery, resource CRUD with
  dry-run and strict field validation, Server-Sent Events watch, pod log
  streaming, events, owned-resource discovery, cluster checks, resource
  capacity and quotas, dynamic reference resolution, server-side dry-run
  validation, the inference playground and a two-endpoint Prometheus proxy.
- **KServe source pipeline**: `make fetch-kserve` fetches only the needed paths
  of the KServe tag matching `VERSION` (sparse, blob-filtered clone; the KServe
  repository is too large to be a Go module). `cmd/gen-crds` generates
  `schemas/kserve/0.21.0/` (one schema per resource version, `index.json` with
  tag and commit provenance, and raw CRDs for the integration tests);
  `make verify` fails on drift.
- **OpenAPI contract** (`api/openapi.yaml`) and generated TypeScript types
  (`web/src/api/generated/schema.d.ts`), with a test that registered routes
  and documented paths stay in sync.
- **Frontend (React, TypeScript, Vite, Tailwind CSS, shadcn/ui-style
  primitives)**: design tokens and light/dark themes from the KServe
  documentation site, authenticated shell, token login page, dashboard with
  per-kind status counts, cluster checks and recent events, sidebar navigation
  built from the catalog and filtered by cluster discovery, generic resource
  lists with sorting, namespace and label filters and live updates, and detail
  pages with Overview, YAML, Events, Workloads and pods (with a streaming log
  viewer) tabs.
- **Create and edit**: schema-driven form engine with curated overlays for all
  12 KServe kinds, wizard steps for InferenceService and LLMInferenceService,
  YAML editor sync, unknown-field preservation, browser validation with a
  no-eval schema interpreter, and server-side dry-run review before create or
  save. Clone, delete, download YAML, edit, scale, canary traffic split and
  rollout restart actions, all permission-gated with the missing verb named.
- **Dynamic references** (`internal/references/registry.yaml`): model formats
  from installed runtimes, serving runtimes, service accounts, secrets,
  ConfigMaps, PVCs, InferenceServices, InferenceGraphs,
  LLMInferenceServiceConfigs, Gateways, HTTPRoutes, InferencePools and storage
  containers; forbidden sources are reported so fields fall back to free text.
- **Accelerator picker**: shows extended resources per node (allocatable,
  allocated, free), product labels, taints, DRA device classes and namespace
  quota limits, and writes `limits`/`requests` for the chosen accelerator.
- **Inference playground**: predict, infer, explain and health requests for
  InferenceServices and OpenAI-compatible paths for LLMInferenceServices, with
  optional headers and request history. The backend only calls the status URL
  of the selected resource (optionally through a configured target, keeping
  the Host header), restricts schemes and headers, does not follow redirects
  and caps body sizes and time.
- **Metrics**: Prometheus query/query-range proxy and charts for request rate,
  average latency and p95 latency using `request_predict_seconds` histograms;
  annotation switches in the InferenceService form and an "Enable metrics"
  action on the Metrics tab.
- **Autocomplete (M7)**: a Radix Popover + cmdk combobox is used for the
  header namespace filter, `metadata.namespace` in forms, every dynamic
  reference field (gateways, service accounts, model formats, runtimes,
  configuration, secrets and the rest) and enums with more than eight options.
  It supports typing to filter, arrow keys, Home/End, Enter, Escape, custom
  typed values and a no-results message. `/api/v1/references/{id}` accepts
  `search` and `limit` and reports `truncated`; name-only sources are listed
  with the Kubernetes metadata client, so Secret and ConfigMap payloads are
  never read, and the combobox queries the server after a pause when a large
  namespace truncated the first page.
- **Deployed models and allocations dashboard (M7)**: new
  `GET /api/v1/cluster/allocations` endpoint and `/models` page listing every
  InferenceService and LLMInferenceService with status, ready pods, model
  format or model URI and requested CPU, memory and accelerators, attributed
  from pod labels using the kubelet request rule. Includes summary cards,
  CPU/memory/accelerator bars against cluster capacity, per-namespace and
  ResourceQuota tables, search, namespace filter and sorting, plus a compact
  dashboard card. Users who cannot list pods or nodes see estimates computed
  from the model specs, marked as estimates, with the missing permission named.
- **Persistent sign-in (M7)**: "Keep me signed in on this device" (checked by
  default) stores the token in browser local storage so new tabs and a
  reopened browser stay signed in; unchecked keeps it in the tab's session
  storage. Other tabs synchronise through the browser `storage` event, sign-in
  and sign-out propagate across tabs, and an expired or rejected saved token
  returns to the login page with an explanation.
- **Packaging**: multi-stage Dockerfile (distroless, non-root), Helm chart in
  `config/helm/kserve-ui` and kustomize manifests in `config/default`.
- **Open-source project files**: MIT licence, NOTICE, README, CONTRIBUTING,
  CODE_OF_CONDUCT, SECURITY, GOVERNANCE, MAINTAINERS, SUPPORT, AGENTS.md, ADRs,
  issue and pull request templates, CODEOWNERS, Dependabot, labeler, DCO check,
  CI (lint, unit/integration tests, generated-file check, build, Helm lint),
  CodeQL, nightly Playwright end-to-end tests on kind with KServe v0.21.0,
  daily KServe release tracking and a release workflow (multi-arch image,
  chart, SBOM, cosign, GitHub release).
- **Tests**: Go unit tests and envtest integration tests against the real
  KServe v0.21.0 CRDs (CRUD, dry-run validation, RBAC pass-through, watch SSE,
  log streaming, references including search/limit and metadata-only listing,
  capacity, allocations, quotas, playground safety and metrics proxy); Vitest
  tests with Testing Library, axe accessibility checks, schema compilation of
  every generated CRD, overlay-path validation against the schemas, form field
  and form section tests, combobox and token storage tests, and Playwright
  end-to-end tests (sign-in, wizard creation with dry-run review, deployed
  models page, deletion, YAML edit, cross-tab sign-in/sign-out and typed
  combobox values).

### Known limitations

- OIDC login, kubeconfig import and multi-cluster support are not part of
  0.21.0.
- The playground does not stream responses and does not make gRPC requests,
  and it does not yet read endpoint paths from HTTPRoutes for
  LLMInferenceServices (the path field is editable and prefilled with
  OpenAI-compatible defaults).
- Metrics charts use the standard KServe request histograms; runtime-specific
  metrics for LLM backends and Serverless queue-proxy panels are not charted.
- Allocations mean requested resources (what the scheduler reserves), not live
  usage; live usage would need a metrics server, which the UI does not require.
  Pods without KServe labels count toward their namespace total only.
- LocalModelCache follows the 0.21 schema (`sourceModelUri`, `modelSize`,
  `nodeGroups`); older per-model fields are not shown.

[Unreleased]: https://github.com/hossamelshamyy/KServeUI/compare/v0.21.0-ui.7...HEAD
[0.21.0-ui.7]: https://github.com/hossamelshamyy/KServeUI/compare/v0.21.0-ui.6...v0.21.0-ui.7
[0.21.0-ui.6]: https://github.com/hossamelshamyy/KServeUI/compare/v0.21.0-ui.5...v0.21.0-ui.6
[0.21.0-ui.5]: https://github.com/hossamelshamyy/KServeUI/compare/v0.21.0-ui.4...v0.21.0-ui.5
[0.21.0-ui.4]: https://github.com/hossamelshamyy/KServeUI/compare/v0.21.0-ui.3...v0.21.0-ui.4
[0.21.0-ui.3]: https://github.com/hossamelshamyy/KServeUI/compare/v0.21.0-ui.2...v0.21.0-ui.3
[0.21.0-ui.2]: https://github.com/hossamelshamyy/KServeUI/compare/v0.21.0...v0.21.0-ui.2
[0.21.0]: https://github.com/hossamelshamyy/KServeUI/releases/tag/v0.21.0
