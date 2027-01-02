# Developer guide

## Prerequisites

| Tool | Version | Notes |
| ---- | ------- | ----- |
| Go | 1.26.8 or newer | Matches the KServe `v0.21.0` module requirement |
| Node.js | 22 LTS or newer | Version pinned in `.nvmrc` (`nvm use`); required by the test toolchain (Vitest 4, jsdom 27) |
| npm | 10 or newer | The project uses npm with lock files |
| Docker | any recent version | Container builds and the kind cluster |
| kind | 0.30 or newer | Local Kubernetes cluster |
| kubectl | recent | Talks to the kind cluster |
| helm | 3 or 4 | Chart development and tests |

## Getting started

```bash
git clone https://github.com/hossamelshamyy/KServeUI.git
cd kserve-ui
make help       # list targets
make verify     # everything CI checks
make dev        # build web app and start the backend on :8080
```

For iterative frontend work start the backend and Vite separately:

```bash
go run -ldflags "-X github.com/hossamelshamyy/KServeUI/internal/version.Version=0.21.0" ./cmd/kserve-ui
npm --prefix web run dev
```

Vite serves the app on <http://localhost:5173> and proxies `/api` to port 8080.

### Kubernetes cluster

`make dev-cluster` creates a kind cluster and installs KServe `v0.21.0` in
RawDeployment mode, which is the mode used by the integration and end-to-end
tests. Integration tests use envtest and do not need the kind cluster.

## Common tasks

| Task | Command |
| ---- | ------- |
| Format sources | `make fmt` |
| Lint | `make lint` |
| Backend tests with race detector | `make test-backend` |
| Web tests with coverage | `make test-frontend` |
| Check generated files are current | `make verify-gen` |
| Regenerate KServe schemas | `make gen-crds` |
| Fetch the pinned KServe source | `make fetch-kserve` |
| Regenerate the API client | `make gen-api` |
| Bump the KServe pin | `make kserve-bump REF=v0.21.1` |

## End-to-end tests

The Playwright suite lives in `tests/e2e` and runs against a cluster with
KServe v0.21.0 and a running backend:

```bash
make dev-cluster
make build
KSERVE_UI_PORT=8080 ./bin/kserve-ui &
kubectl create namespace demo
kubectl create serviceaccount demo-sa -n demo
kubectl create clusterrolebinding demo-admin --clusterrole=cluster-admin --serviceaccount=demo:demo-sa
kubectl create token demo-sa -n demo > /tmp/token
npm ci --prefix tests/e2e
npx --prefix tests/e2e playwright install chromium
KSERVE_UI_URL=http://127.0.0.1:8080 KSERVE_UI_TOKEN="$(cat /tmp/token)" make e2e
```

The suite covers signing in, browsing resources, creating an InferenceService
with the wizard (including the server-side dry-run review and deletion) and
editing one through YAML. `.github/workflows/e2e.yml` runs the same steps in a
kind cluster nightly and when a pull request gets the `area/e2e` label.

## Schema validation in the browser

`web/src/lib/kubernetesSchema.ts` converts the CRD OpenAPI schemas and
validates resources with a small interpreter instead of an eval-based
validator: the Content Security Policy (`script-src 'self'`) blocks eval. The
interpreter supports the keywords present in the KServe CRDs (`type`,
`properties`, `required`, `additionalProperties`, `items`, `enum`, `anyOf`,
`minimum`/`maximum`, `minLength`/`maxLength`, `pattern`, `minItems`/`maxItems`,
`minProperties`/`maxProperties`). CEL rules (`x-kubernetes-validations`) are
enforced by the API server during the dry-run validation.

## Dependent references and starter templates

Reference fields can depend on a sibling value with `referenceParams` in the
overlay; the backend resolves `namespaces`, `gatewaySections` (parent
`gateway`/`gatewayNamespace`) and `configMapKeys` (parent `configMap`). JSON
fields with a `boilerplate` key get an insert/replace starter template from
`web/src/lib/boilerplates.ts`; every starter is validated against the generated
schema in `web/src/lib/boilerplates.test.ts`.

## M10: LocalModel, generic CRDs, EPP, assembly and dashboards

- `hack/dev-cluster.sh` installs the official KServe v0.21 LocalModel addon by
  default (`KSERVE_UI_INSTALL_LOCALMODEL=false` skips it) and labels the first
  kind node `kserve/localmodel=worker` so the node agent runs. LocalModel node
  groups are resolved by the `localModelNodeGroups` reference and selected with
  the `reference-array` widget; PV/PVC starters live in
  `web/src/lib/boilerplates.ts`.
- `GET /api/v1/cluster/crds` lists installed CustomResourceDefinitions with
  the user's permissions. Discovery now returns every CRD-backed resource;
  catalog entries with `kserve: false` and unrecognised CRDs use
  `GenericResourceForm` (YAML only, dry-run `/api/v1/validate`, then create or
  update).
- The EPP builder lives in `web/src/lib/epp.ts` (types, presets, validation,
  summary) and `web/src/features/create/EppBuilder.tsx`. It is wired to
  `spec.router.scheduler.config.inline` through the `epp` widget.
- `GET /api/v1/owned/{group}/{version}/{resource}/{namespace}/{name}/graph`
  builds nodes and typed edges in `internal/api/ownedgraph.go`
  (`buildOwnedGraph` is the pure edge builder). Nodes carry a semantic `tier`:
  target, KServe CRDs, Gateway API resources, native Kubernetes resources and
  pods. `collectGraphReferences` follows HTTPRoute backendRefs and
  InferencePool endpointPickerRefs. The **Dependencies** tab lazy-loads
  `web/src/features/resources/DependencyGraph.tsx`, which renders one tier per
  column with React Flow (`@xyflow/react`). Graph conversion and labels are in
  `web/src/lib/dependencyGraph.ts`; the accessible table and relationship list
  always remain available below the canvas.
- KernelCache CRDs are extracted by `cmd/gen-crds` from the pinned
  `install/v0.21.0/kserve.yaml` in addition to `config/crd/full`. The
  `/kernel-cache` page and overlays support the four resources when the
  cluster already serves them. `hack/fetch-kserve.sh` sparse-checks out the
  pinned install manifest for schema generation.
- Reusable EPP configurations are `LLMInferenceServiceConfig` objects marked
  with label `kserve-ui/reusable-epp=true`; `/epps` lists them and the create
  form is the normal catalog form with `?kind=epp`, which swaps in
  `reusableEppOverlay` and auto-adds the label.
- `GET /api/v1/dashboard/overview?namespace=` aggregates resource health,
  KServe-managed pod phases, KServe-filtered recent events, ResourceQuota
  usage, LocalModel cache stats and insights (`internal/api/dashboard.go`, pure
  `buildDashboardOverview`). `/cluster/allocations` also filters to
  KServe-managed pods. Chart primitives are in
  `web/src/design-system/Charts.tsx`; their legends and bar labels wrap inside
  cards to avoid overflow on wide data.
- The app shell is full width: there is no centered `max-w-content` column.
- `Release` is still triggered by version tags, but its verify job checks that
  the tag commit is reachable from `origin/main` before any artifact is built
  or published.

## Controller-owned workload transitions

Some edits force KServe to recreate controller-owned workloads because their
selectors are immutable. The transition rules live in
`web/src/lib/transitions.ts`; detected transitions never use a plain update.
The form offers cloning with the edited object or calls
`POST /api/v1/resources/{group}/{version}/{resource}/{namespace}/{name}/recreate-workloads`,
which dry-runs the edit, verifies ownership of the affected workloads and
returns per-workload warnings. `web/src/lib/kubeErrors.ts` classifies
immutable-selector errors for the detail page and events view.

Placement autocomplete comes from `GET /api/v1/cluster/placement` and is used
by `web/src/features/capacity/PlacementEditor.tsx`.

## Working with KServe specs

The KServe source code is the specification. It is read from the checkout of
the KServe tag matching `VERSION`, never from the documentation website. The
repository is too large to be used as a Go module dependency, so it is fetched
with a sparse clone:

```bash
make fetch-kserve
ls .cache/kserve/v0.21.0
```

Places worth knowing in the fetched KServe source:

| What | Path in the KServe source |
| ---- | ------------------------- |
| CRD manifests | `config/crd/full/` |
| API types, defaults, validation | `pkg/apis/serving/{v1beta1,v1alpha1,v1alpha2}/` |
| Annotation keys, ports, endpoint paths | `pkg/constants/constants.go` |
| Inference protocol OpenAPI | `pkg/openapi/swagger.json` |
| Model-server metrics | `python/kserve/kserve/metrics.py` |
| Cluster configuration template | `config/configmap/inferenceservice.yaml` |

Questions marked `[VERIFY]` in the delivery plan are tracked in
`docs/internal/kservespec-0.21.md`. When you answer one, record the file and
the value found there.

## Adding a reference field

1. Add an entry to the registry in `internal/references/registry.yaml` with an
   `id`, the source resources, and the expression that produces option values.
2. Point the overlay of the form field at the id.
3. Add resolver tests with fixtures and a component test with mocked options.
4. Make sure the overlay-path test still passes.

## Adding a field to a form

Forms are generated from schemas, so new fields appear automatically. To
change the presentation, add the path to the kind's overlay in
`web/src/features/create/overlays/`. Allowed overrides: order, section,
label, help, widget, visibility condition. The overlay test fails for paths
that do not exist in the schema.

## UI conventions

- Use design tokens (`bg-card`, `text-foreground`, `bg-primary`, ...) from
  `web/src/design-system/tokens.css`; never hard-code colours.
- Reusable primitives go to `web/src/design-system`, feature components to
  `web/src/features/<feature>`.
- Every loading, empty and error state needs a designed view.
- Run the accessibility tests; axe violations fail the suite.

## Submitting changes

See [CONTRIBUTING.md](../CONTRIBUTING.md). In short: branch from `main`, add
tests, run `make verify`, commit with a signed-off Conventional Commit, and
open a pull request.
