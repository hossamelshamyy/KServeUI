# AGENTS.md

Conventions for contributors who use coding agents. Read
[CONTRIBUTING.md](CONTRIBUTING.md) and `docs/architecture.md` first.

## Commands

| Purpose | Command |
| ------- | ------- |
| Everything CI checks | `make verify` |
| Backend tests | `make test-backend` |
| Web unit tests | `make test-frontend` |
| Format | `make fmt` |
| Run locally | `make dev` |
| Regenerate KServe schemas | `make gen-crds` |
| Regenerate the API client | `make gen-api` |
| Fetch the pinned KServe source | `make fetch-kserve` |

## Where things live

- Backend entry point: `cmd/kserve-ui`. Packages: `internal/`.
- Schema generator: `cmd/gen-crds`. Output: `schemas/kserve/<version>/`.
- API contract: `api/openapi.yaml`. Generated client: `web/src/api/generated/`.
- Web app: `web/src`. Feature code under `web/src/features/`, reusable
  primitives under `web/src/design-system/`, design tokens in
  `web/src/design-system/tokens.css`.

## Rules

1. **Never edit generated files.** `schemas/kserve/` and
   `web/src/api/generated/` are produced by `make gen-crds` and `make gen-api`.
   `make verify` fails when they drift.
2. **The KServe source is the specification.** Read specs, field names,
   defaults and validation from the KServe source at the tag matching `VERSION`
   (`make fetch-kserve` places it in `.cache/kserve/`), never from the KServe
   documentation website. The documentation site is used only for design
   tokens.
3. **Record verified KServe facts** in `docs/internal/kservespec-0.21.md` when
   you answer a `[VERIFY]` question or rely on a source detail.
4. **Every source file needs the copyright and SPDX header.** Run
   `make license-check`.
5. **No cluster credentials in the backend.** Requests use the logged-in
   user's token.
6. **Writes use dry-run validation first.** `dryRun=All` and
   `fieldValidation=Strict` before the real request.
7. **Do not introduce the KServe logo or claim affiliation** with KServe, CNCF
   or LF Projects.
8. **Tests come with behaviour changes.** UI: Vitest and Testing Library in
   `web/src`. Backend: `go test` with envtest where a cluster API is involved.
9. **Commits** use Conventional Commits and carry a `Signed-off-by` line.
