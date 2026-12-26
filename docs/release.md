# Release process

KServe UI releases track KServe releases. The release version equals the KServe
version the build is pinned to. See [ADR 0004](adr/0004-versioning-follows-kserve.md).

## Version rule

`VERSION`, the directory `schemas/kserve/<version>/` (with the KServe tag and
commit in its `index.json`) and the Helm chart `appVersion` carry the same
`major.minor.patch`. `make verify-version` (part of `make verify`) fails when
they disagree.

### UI-only fixes between KServe releases

If a fix is needed before KServe publishes its next tag, release it with a
suffix: `0.21.0-ui.1`, `0.21.0-ui.2`. The KServe pin and `schemas/kserve/0.21.0`
stay unchanged. The version check compares the part before the suffix.

## Branches

- `main` develops the next version.
- Each released minor gets a long-lived `release-0.N` branch for fixes, the
  same model KServe uses.

## Bumping the KServe version

When KServe publishes a stable tag:

1. The `kserve-track` workflow checks daily for a newer stable KServe release.
   When the latest tag differs from `VERSION`, it runs
   `make kserve-bump REF=vX.Y.Z` and opens a pull request titled
   `chore(kserve): bump to vX.Y.Z`.
2. `make kserve-bump REF=vX.Y.Z`:
   - sets `VERSION` to `X.Y.Z`,
   - fetches the KServe source at `vX.Y.Z` with `make fetch-kserve`,
   - regenerates `schemas/kserve/X.Y.Z/` with `make gen-crds`,
   - updates the Chart `appVersion`,
   - adds a changelog section.
3. Review the pull request: confirm the `[VERIFY]` items for the new version
   in `docs/internal/`, add overlays and references for new fields, and confirm
   CI is green.
4. Merge. The commit to `main` is the release candidate.

KServe pre-release tags (`-rc`) are ignored.

## Tagging a release

1. Update `CHANGELOG.md`: replace `- unreleased` with the date of the release.
2. Make sure `make verify` passes on the commit to release.
3. Tag and push:

   ```bash
   git tag -s vX.Y.Z -m "KServe UI vX.Y.Z (KServe vX.Y.Z)"
   git push origin vX.Y.Z
   ```

4. The `release` workflow runs on the tag:
   - runs `make verify` again,
   - builds multi-arch images (`linux/amd64`, `linux/arm64`) and pushes the
     lower-cased repository path, for example
     `ghcr.io/hossamelshamyy/kserveui:0.21.0-ui.2`,
   - packages the Helm chart and pushes it to
     `oci://ghcr.io/hossamelshamyy/kserveui/charts/kserve-ui`,
   - builds linux/amd64 and linux/arm64 archives, checksums, the chart package
     and an SBOM, signs the image digest with cosign (keyless),
   - publishes a GitHub Release with the changelog section and those artifacts.

## Release checklist

- [ ] `VERSION`, `schemas/kserve/` and `Chart.yaml` agree (`make verify-version`).
- [ ] `CHANGELOG.md` has a dated section for the version.
- [ ] `make verify` passes on the tagged commit.
- [ ] `e2e` workflow passes against KServe `vX.Y.Z` on kind.
- [ ] README compatibility table mentions the release.
- [ ] The release notes contain the changelog section and the image and chart co-ordinates.
- [ ] Repository description and README identify the release as beta software.
