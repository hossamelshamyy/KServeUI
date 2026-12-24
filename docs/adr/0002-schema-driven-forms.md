# 0002. Schema-driven forms generated from KServe source

- **Status:** accepted
- **Date:** 2026-12-22
- **Deciders:** project founders

## Context

The UI must support creating and editing every KServe custom resource across
versions, including resources that are added or changed in later KServe
releases. Hand-written forms per kind duplicate the CRD schema, drift when
KServe changes and hide fields, which hurts users who need less common
options.

Options considered:

1. **Hand-written forms per kind.** Good layout control, high maintenance.
2. **YAML-only editing.** Always complete, but poor for newcomers and for
   fields that reference other resources.
3. **Schema-driven forms** generated from the CRD OpenAPI schemas in the
   schema files generated from the CRDs in the KServe source at the tag
   matching `VERSION`, with a small hand-curated presentation overlay.

## Decision

Generate JSON schema files from the CRDs in the KServe release that matches
`VERSION` (`config/crd/full`). Render forms from those schemas with a single
generic engine. Presentation details (order, grouping, labels, widgets and
reference lookups) live in per-kind overlays. Every object is validatable with
Ajv in the browser, and a YAML view stays in sync with the form. Defaults and
webhook validation are not re-implemented: the backend sends a dry-run request
to the API server, which applies the real defaults and validating webhooks.

## Consequences

- A new KServe version can be supported by bumping the pin and regenerating
  schemas (`make kserve-bump`); new fields appear in forms automatically.
- Overlays can refer only to paths that exist in the schema; a test enforces
  this.
- Unknown fields are preserved because the form state is the complete object.
- The UI avoids copying documentation; schema descriptions come from Go doc
  comments in the KServe source.
- Some complex layouts need widget overrides (accelerators, key-value pairs,
  raw YAML subtrees).
