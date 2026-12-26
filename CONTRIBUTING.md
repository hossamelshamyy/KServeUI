# Contributing to KServe UI

Thank you for your interest in contributing. This document explains how to set
up a development environment, how we work and what we expect from a change.

## Code of conduct

Everyone who takes part in this project is expected to follow our
[Code of Conduct](CODE_OF_CONDUCT.md). Report unacceptable behaviour to the
maintainers.

## Ways to contribute

- Report bugs and request features through [issues](https://github.com/hossamelshamyy/KServeUI/issues/new/choose).
- Ask and answer questions in [Discussions](https://github.com/hossamelshamyy/KServeUI/discussions).
- Improve documentation, examples and the developer guide.
- Pick an issue labelled `good first issue` or `help wanted`.
- Review pull requests and help other contributors.

If you plan a large change, open an issue or discussion first so that we can
agree on the direction.

## Development setup

Requirements:

- Go 1.26.8 or newer
- Node.js 22 LTS or newer (see `.nvmrc`) and npm
- Docker and [kind](https://kind.sigs.k8s.io/)
- `kubectl` and `helm`

```bash
make help          # list the available targets
make dev           # build the web app and run the backend on :8080
make verify        # everything CI checks: formatting, licence headers, lint, tests, versions, generated files, build
```

For the web app with hot reload, run the backend and Vite in two terminals:

```bash
make test-backend
npm --prefix web run dev
```

The web dev server proxies `/api` to the backend on port 8080.

A local Kubernetes cluster with KServe `v0.21.0` installed is needed for the
integration and end-to-end suites. `make dev-cluster` creates one.

## Project layout

| Path                  | Contents                                                     |
| --------------------- | ------------------------------------------------------------ |
| `cmd/kserve-ui`       | Backend entry point                                          |
| `cmd/gen-crds`        | Generator for the embedded KServe schemas                    |
| `internal/`           | Backend packages (API, auth, catalog, references, capacity)  |
| `web/`                | React frontend (Vite, TypeScript, shadcn/ui, Tailwind CSS)   |
| `api/openapi.yaml`    | Backend API contract                                         |
| `schemas/kserve/`     | Generated KServe schemas, committed                          |
| `config/`             | Kustomize manifests and the Helm chart                       |
| `hack/`               | Scripts and tooling                                          |
| `tests/`              | Integration and end-to-end tests                             |
| `docs/`               | Architecture, developer guide and decision records           |

The architecture and the reasoning behind it are described in
[docs/architecture.md](docs/architecture.md) and the decision records in
`docs/adr/`.

## Ground rules

1. **The KServe source code is the specification.** Field names, defaults and
   validation come from the KServe source at the tag matching `VERSION`, which
   `make fetch-kserve` places in `.cache/kserve/` (see
   [ADR 0001](docs/adr/0001-go-backend-with-kserve-module.md)). Do not take
   specs from the KServe documentation website. The documentation site is used
   only as the source for design tokens (colours, typography, card style).
2. **Generated files are never edited by hand.** `schemas/` is produced by
   `make gen-crds` and the API client by `make gen-api`. `make verify` fails
   when they drift.
3. **The UI acts as the logged-in user.** Never add code that uses the UI's
   own service account to read or write cluster resources.
4. **Writes are validated first.** Create and edit requests are sent to the API
   server as a dry-run with `fieldValidation=Strict` before the real request.
5. **No KServe logo or trademark misuse.** See [docs/branding.md](docs/branding.md).

## Making a change

1. Fork the repository and create a branch from `main`
   (for example `feat/playground-header`).
2. Make your change and add or update tests.
3. Run `make verify`.
4. Commit with a [Conventional Commit](https://www.conventionalcommits.org/)
   message and sign off the commit:

   ```bash
   git commit -s -m "feat(web): add request history to the playground"
   ```

   The `Signed-off-by` line is the [Developer Certificate of Origin](https://developercertificate.org/):
   by adding it you certify that you wrote the change or have the right to
   submit it under the project licence. Every commit in a pull request needs one.

5. Open a pull request using the template. Fill in the checklist, link the
   issue and add screenshots for visible changes.
6. Wait for review. All CI jobs must pass before a pull request is merged.

### Commit types

`feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`.
Scopes in common use: `api`, `web`, `schemas`, `ci`, `docs`, `deps`, `kserve`.

## Code style

- **Go:** `gofmt`, `go vet` and `golangci-lint` (config in `.golangci.yml`).
  Wrap errors with `%w`. Keep packages focused and document exported
  identifiers.
- **TypeScript and React:** ESLint and Prettier handle formatting. Strict
  TypeScript; avoid `any`. Components live in `web/src/design-system` when they
  are reusable primitives and in `web/src/features` otherwise. Use the design
  tokens; do not hard-code colours.
- **Tests:** every bug fix comes with a regression test. New UI behaviour gets a
  component test; backend behaviour gets a unit or integration test.
- **Files:** every source file starts with the copyright and SPDX header used
  across the repository (`make license-check` checks it).

## Adding a dynamic reference

Reference fields are resolved by the backend registry in
`internal/references/registry.yaml` and rendered by the reference dropdown in
the frontend.

1. Add an entry to the registry with an `id`, the source resources to read and
   the field that produces the option values.
2. Point the overlay of the form field at the entry.
3. Add a resolver test with fixture objects and a component test with mocked
   options.
4. Update the overlay-path test, which checks that every overlay field exists
   in the schema.

## Adding a field to a form

Forms are generated from the schema, so a new field usually needs no work.
To change how a field looks or where it appears:

1. Add the path to the overlay of that kind in
   `web/src/features/create/overlays/`.
2. Use an existing widget if possible (`reference`, `accelerator`, `keyValue`,
   `yaml`).
3. The help text defaults to the description in the KServe source; only
   override it when the schema description is unclear.

## Tracking a new KServe release

1. Open an issue with the "KServe version bump" template (or wait for the
   tracker workflow to open it).
2. Run `make kserve-bump REF=vX.Y.Z`. This updates `VERSION`, fetches the new
   KServe source, regenerates `schemas/kserve/<version>/` and adds a changelog
   entry.
3. Confirm every `[VERIFY]` item in `docs/internal/` for the new version and add
   overlays or resolvers for new fields.
4. Open a pull request. Releases are tagged after it merges.

## Governance

Decisions are made according to [GOVERNANCE.md](GOVERNANCE.md). Significant
technical decisions are written down as ADRs in `docs/adr/`.

## Licence

By contributing you agree that your contributions are licensed under the
[MIT Licence](LICENSE).
