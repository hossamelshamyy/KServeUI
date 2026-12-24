# 0006. Controller-owned workload transitions

- **Status:** accepted
- **Date:** 2026-12-24
- **Deciders:** project founders

## Context

Some KServe edits cannot be applied by updating controller-owned workloads in
place. For LLMInferenceService, adding or removing `spec.prefill` changes the
main Deployment's `llm-d.ai/role` selector between `both` and `decode`.
Deployment selectors are immutable, so KServe reconciliation fails with
`spec.selector: Invalid value: ... field is immutable`.

The UI must not silently turn an edit into a controller reconciliation error,
and it must not delete arbitrary resources to recover.

## Decision

1. The LLMInferenceService form exposes workload topology explicitly instead
   of a bare `spec.prefill.replicas` field.
2. The edit form compares the loaded object with the edited object through an
   extensible transition registry. Detected transitions never use a plain
   `PUT`; the user chooses **Clone as new service** or **Recreate workloads
   and apply**.
3. **Clone as new service** carries the edited object in router state so the
   new resource keeps the desired spec while the original is untouched.
4. **Recreate workloads and apply** calls the generic backend endpoint
   `POST /api/v1/resources/{group}/{version}/{resource}/{namespace}/{name}/recreate-workloads`.
   The endpoint dry-runs the update with strict validation, applies the update,
   then deletes only Deployments, StatefulSets and LeaderWorkerSets verified to
   be owned by the edited object (ownerReference UID or KServe labels). Delete
   failures are returned as warnings; the endpoint never reports a partial
   migration as full success.
5. Kubernetes immutable-selector errors are classified and explained with
   remediation actions on the detail page and Events tab as a fallback for any
   transition not caught by the form.

## Consequences

- Topology edits either create a new service or explicitly recreate
  controller-owned workloads; they do not produce a silent immutable-selector
  loop.
- All cluster calls still use the logged-in user's token, so update and delete
  permissions apply unchanged.
- Adding a rule for another kind requires only a new transition-registry entry
  and, if needed, an overlay hint; the endpoint is generic.
