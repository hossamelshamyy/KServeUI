# 0001. Go backend with KServe source pinned by tag

- **Status:** accepted (amended 2026-12-22)
- **Date:** 2026-12-22
- **Deciders:** project founders

## Context

KServe UI needs to read and write KServe resources and know their fields,
annotation keys and API behaviour. KServe's API types, CRD manifests and
constants are written in Go and published in the repository
`github.com/kserve/kserve`, tagged with the same `vX.Y.Z` releases as KServe.

Options considered:

1. **Browser-only single-page app** that calls the Kubernetes API server
   directly. This needs CORS on the API server, exposes the token to any script
   on the page, and cannot share KServe's definitions.
2. **Python backend.** Slower for watch-heavy workloads and the server-side
   Go definitions are not directly reusable.
3. **Go backend** that depends on `github.com/kserve/kserve` as a Go module
   pinned to the matching tag.
4. **Go backend** with the KServe source fetched at the matching tag by a
   script, used to generate schemas and constants at development time.

### Amendment, 2026-12-22: the Go module cannot be fetched

Option 3 turned out to be impossible. `proxy.golang.org` refuses to build a
module zip for `github.com/kserve/kserve@v0.21.0`:

```
not found: create zip: module source tree too large (max size is 524288000 bytes)
```

The module-direct fallback fails with the same limit because the Go tool
itself refuses to create a module zip larger than 500 MB. No import of the
module is possible, including the `pkg/constants` and `pkg/apis` packages.

## Decision

Use a **Go backend** that does not depend on the `github.com/kserve/kserve` Go
module. The KServe source is pinned by the version in `VERSION` (UI version
equals KServe version). `hack/fetch-kserve.sh` downloads only the required
paths from the tag with a sparse, blob-filtered clone into
`.cache/kserve/<tag>/` (seen at 12 MB and about a second for `v0.21.0`):

- `config/crd/full/` for the CRDs that `cmd/gen-crds` turns into JSON schemas
  committed under `schemas/kserve/0.21.0/`;
- `config/configmap/`, `config/rbac/`, `pkg/constants/`, `pkg/apis/serving/`,
  `pkg/openapi/` and `python/kserve/kserve/metrics.py` as reference material
  for constants, reference resolvers, endpoints and metric names.

The backend talks to Kubernetes with the official `client-go` dynamic and
typed clients (unstructured resources plus discovery), not with KServe Go
structs. Details taken from the KServe source (annotation keys, fields, paths)
live in our own packages and in the generated schemas, each recorded with the
source path in `docs/internal/kservespec-<minor>.md`.

## Consequences

- The pin stays exact and reproducible: the tag is the source of truth, and
  the generator records the commit in `schemas/kserve/<version>/index.json`.
- Normal builds and tests do not need the KServe checkout at all; only
  `make gen-crds` and `make kserve-bump` fetch it. It is cached in CI.
- Regeneration needs network access (or a cached `.cache/kserve/<tag>`).
- The backend no longer gets compile-time types from KServe. Field access is
  through unstructured maps and generated schemas; behaviour that relies on
  KServe's defaults or validation is delegated to the API server (dry-run)
  rather than re-implemented.
- The dependency tree of the backend is much smaller and builds faster.
- Contributors need Go 1.26.8 or newer, which matches what KServe requires.
