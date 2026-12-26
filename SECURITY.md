# Security policy

## Supported versions

Security fixes are made for the latest `0.21.x` release. Older releases are
not supported.

| Version         | Supported          |
| --------------- | ------------------ |
| latest `0.21.x` | :white_check_mark: |
| older releases  | :x:                |

## Reporting a vulnerability

**Please do not report security vulnerabilities in public issues,
discussions or pull requests.**

Report them privately through
[GitHub Security Advisories](https://github.com/hossamelshamyy/KServeUI/security/advisories/new).
If you cannot use GitHub, contact the maintainers listed in
[MAINTAINERS.md](MAINTAINERS.md).

Please include:

- a description of the issue and its impact;
- the KServe UI version, KServe version and deployment mode;
- steps to reproduce or a proof of concept;
- any suggestions for a fix or mitigation.

We aim to acknowledge reports within three business days and will keep you
informed as we investigate. We will credit reporters in the advisory unless you
prefer otherwise.

## Security model

KServe UI runs in front of the Kubernetes API server and acts as the user who
is logged in.

- The backend has no cluster permissions of its own. Every request to the API
  server carries the logged-in user's token, so Kubernetes RBAC applies
  unchanged.
- Tokens are kept in the browser's storage (local storage when "Keep me signed
  in on this device" is checked, otherwise the tab's session storage) and are
  never written to server-side disk or to logs by the UI. Signing out clears
  both stores, and an expired or rejected token returns the user to the sign-in
  page.
- The backend forwards only the input and output stated in the API reference:
  the inference playground reaches only the service that was selected, and the
  Prometheus proxy reaches only the query endpoints.

Reports about the security of KServe itself or Kubernetes should go to those
projects.
