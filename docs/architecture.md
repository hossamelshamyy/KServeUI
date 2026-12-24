# Architecture

This document describes how KServe UI is put together. Decisions and their
rationale are recorded in [`docs/adr/`](adr/).

## Overview

KServe UI is a single container with two parts:

- a **Go backend** that serves the API and the built web app, and
- a **React single-page app** that is generated from the backend's OpenAPI
  contract and from schemas generated out of the KServe source.

```
Browser (React SPA)                      kserve-ui backend (Go)                Kubernetes API server
  token in browser storage --Bearer-->   attaches the user's token    -->     every call made as the user
  forms, YAML, charts                    dynamic client, watch, logs            CRD validation, KServe webhooks
                                         embedded KServe 0.21 schemas
                                         reference resolvers, capacity
                                         playground forwarder, Prometheus proxy
```

### Backend

| Package                 | Responsibility                                                              |
| ----------------------- | --------------------------------------------------------------------------- |
| `cmd/kserve-ui`         | Entry point, HTTP server, graceful shutdown                                 |
| `internal/api`          | HTTP handlers, middleware, OpenAPI contract in `api/openapi.yaml`           |
| `internal/auth`         | Token extraction, per-user Kubernetes client configuration, transport cache |
| `internal/kube`         | List, get, create, update, patch, delete, dry-run, watch, logs, events      |
| `internal/catalog`      | Embedded schemas and the resource catalog                                   |
| `internal/references`   | Reference registry and resolvers                                            |
| `internal/capacity`     | Nodes, accelerators, quotas, DRA                                            |
| `internal/owned`        | Resources KServe created for a service                                      |
| `internal/kserveinfo`   | KServe version, deployment mode, cluster checks                             |
| `internal/playground`   | Forwarding of test inference requests with safety rules                     |
| `internal/metricsproxy` | Prometheus query proxy                                                      |
| `cmd/gen-crds`          | Generator that reads CRDs from the fetched KServe source                    |

The backend has no cluster permissions of its own. Every API call to the
cluster carries the token of the user who made the request, so Kubernetes RBAC
applies unchanged. See [ADR 0003](adr/0003-token-passthrough-authentication.md).

### Schemas and forms

1. `make fetch-kserve` checks out only the needed KServe source paths at the
   tag matching `VERSION` into `.cache/kserve/<tag>/`. The repository is too
   large to be used as a Go module dependency (see
   [ADR 0001](adr/0001-go-backend-with-kserve-module.md)). `make gen-crds` runs
   `cmd/gen-crds`, which reads the CRD manifests under `config/crd/full` and
   writes JSON schemas and an index with provenance to
   `schemas/kserve/<version>/`.
2. The backend embeds that directory and serves it through `/api/v1/catalog`
   and `/api/v1/schemas/...`.
3. The web app renders forms from those schemas. Presentation details live in
   per-kind overlays; dynamic reference fields are resolved by the backend
   registry (`/api/v1/references/{id}`).
4. Defaults and validation are not re-implemented in the browser. The form
   validates structure with a small JSON Schema interpreter (no eval, so the
   strict Content Security Policy holds) and then asks the backend to send a
   dry-run create or replace with `fieldValidation=Strict`; the API server
   applies defaults and runs KServe's validating webhooks.

See [ADR 0002](adr/0002-schema-driven-forms.md).

### Frontend

- `web/src/app`: router, providers, layout, theme.
- `web/src/design-system`: design tokens, primitives (shadcn/ui), `BrandMark`.
- `web/src/api`: generated TypeScript client, query hooks, token transport.
- `web/src/features`: dashboard, deployed models and allocations, resources
  (list, detail, YAML, events, owned resources, logs, actions: edit, clone,
  download, scale, canary split, restart, delete), create/edit (form engine,
  overlays for all 12 kinds, wizard steps, comboboxes), references, capacity
  (accelerator picker), playground, metrics (Prometheus charts) and settings.

Light and dark themes are selected with the `data-theme` attribute on the
`<html>` element and the tokens in `web/src/design-system/tokens.css`. See
[ADR 0005](adr/0005-react-shadcn-tailwind.md) and [branding](branding.md).

### Cluster access and safety

- **Playground:** requests go only to the selected service (its status URL or
  its predictor Service). No user-supplied URL is accepted. Only `http` and
  `https` are allowed, headers are restricted, body and response sizes are
  capped and requests time out after 60 seconds.
- **Metrics:** only Prometheus `/api/v1/query` and `/api/v1/query_range` are
  proxied, to the URL configured with `KSERVE_UI_PROMETHEUS_URL`.
- **Static content:** the backend serves the built app and falls back to
  `index.html` for client-side routes. Responses set a strict content security
  policy.

## Versioning

The UI version equals the KServe version it is built from. `VERSION`, the
generated directory `schemas/kserve/<version>/` (with the KServe tag and
commit recorded in its `index.json`) and the chart `appVersion` must match. See
[ADR 0004](adr/0004-versioning-follows-kserve.md) and
[release.md](release.md).
