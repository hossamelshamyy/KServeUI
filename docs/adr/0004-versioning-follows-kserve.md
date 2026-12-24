# 0004. Versioning follows KServe

- **Status:** accepted
- **Date:** 2026-12-22
- **Deciders:** project founders

## Context

KServe UI depends on KServe's APIs, defaults and webhooks. A user who installs
KServe 0.21.1 should know which UI release is known to work with it.

## Decision

The UI release version equals the KServe release it is built from. KServe
`v0.21.0` corresponds to KServe UI `v0.21.0`; KServe `v0.21.1` corresponds to
KServe UI `v0.21.1`. `VERSION`, the generated directory under
`schemas/kserve/` (whose `index.json` records the KServe tag and commit) and
the Helm chart `appVersion` must agree, and CI enforces this.

- `main` develops the next version; each released minor gets a `release-0.N`
  branch, like KServe.
- A scheduled workflow watches KServe's latest stable release and opens a pull
  request running `make kserve-bump REF=vX.Y.Z` when it differs from the pin.
- KServe pre-release tags are ignored.
- A fix needed in the UI between two KServe tags is released with a suffix:
  `v0.21.0-ui.1`, `v0.21.0-ui.2` and so on, while the KServe pin stays
  `v0.21.0`.

## Consequences

- The version alone tells a user which KServe release is supported.
- Releases of the UI are tied to KServe's release cadence. Urgent UI fixes use
  the `-ui.N` convention.
- The UI can support other KServe versions later by building from a different
  pin, but only one version is supported at a time.
