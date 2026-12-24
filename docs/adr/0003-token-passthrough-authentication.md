# 0003. Token pass-through authentication

- **Status:** accepted
- **Date:** 2026-12-22
- **Deciders:** project founders

## Context

A Kubernetes UI needs credentials for the API server. Two common designs are
a service account that the UI uses for every request, or acting as the
logged-in user. The first gives every UI user the union of the UI's
permissions and hides RBAC differences; the second keeps Kubernetes
authorization intact.

## Decision

The backend has no cluster permissions of its own. In 0.21.0 the user pastes
a Kubernetes token on the login page. The browser sends it as
`Authorization: Bearer` on every call to the backend. With "Keep me signed in
on this device" checked (the default) the token is kept in local storage and
shared across tabs; otherwise it stays in the current tab's session storage. For each request the backend builds a Kubernetes client
with that token and forwards the call to the API server. A transport cache
keyed by a hash of the token keeps connections efficient. UI actions are
enabled or disabled from `SelfSubjectRulesReview` results.

OIDC login, kubeconfig import and multi-cluster support are out of scope for
0.21.0 and may add server-side sessions later.

## Consequences

- Kubernetes RBAC applies unchanged; a forbidden request surfaces the API
  server's 403 message to the user.
- The UI's service account needs no RBAC bindings for cluster resources.
- Tokens live in the browser's storage and can be extracted by a cross-site
  scripting bug; a strict content security policy mitigates this.
- Remembering a token across tabs does not require server-side state. Other
  tabs watch the `storage` event: a remembered token is verified when another
  tab stores it, and removing it signs out every tab. An expired token is
  rejected by the API server (401) and the login page explains why.
- An httpOnly cookie is not used in 0.21.0: it would require server-side
  sessions or an encrypted cookie plus CSRF protection, which does not fit the
  stateless pass-through design. It remains a possible later option.
- The UI is usable in environments without the in-cluster config (local
  development against any API server the backend can reach).
