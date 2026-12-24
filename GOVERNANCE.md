# Governance

KServe UI is an independent community project. This document describes how it
is run, who makes decisions and how you can become a maintainer.

## Values

- **Users first.** The UI exists to make KServe easier to operate safely.
- **Compatibility.** Each release targets the KServe version with the same
  number, and the source code of that KServe release is the specification.
- **Openness.** Decisions are made in public issues, pull requests and
  discussions, and recorded in writing.
- **Kindness.** We follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Roles

### Contributor

Anyone who contributes code, documentation, reviews, designs or answers
questions. No formal role or permissions are needed.

### Reviewer

A contributor who has shown good judgement and is trusted to review pull
requests in areas they know well. Reviewers are listed in `OWNERS` files and
`CODEOWNERS`. Reviewers can approve but not merge changes.

### Maintainer

Maintainers are listed in [MAINTAINERS.md](MAINTAINERS.md). They can merge
pull requests, manage releases, manage repository settings and appoint or
remove reviewers and maintainers. Maintainers are expected to:

- review pull requests in their areas within a reasonable time;
- keep `main` releasable;
- follow the release process in [docs/release.md](docs/release.md);
- act on security reports and code of conduct reports;
- help new contributors get their first changes merged.

### Becoming a reviewer or maintainer

A contributor becomes a reviewer or maintainer through nomination by a current
maintainer and lazy consensus of the maintainers (no objection within five
business days). There is no fixed quota of contributions; sustained, thoughtful
participation and good judgement matter more than volume.

Maintainers who have been inactive for six months are moved to emeritus
status, with thanks. They can return to active status on request.

## Decision making

- **Day to day changes** (bug fixes, small features, documentation) are decided
  by pull request review. One approval from a reviewer or maintainer and passing
  CI is enough to merge.
- **Significant changes** (architecture, user-facing design, new dependencies
  in the backend, API changes) need agreement on the approach in an issue or
  discussion before implementation. Once agreed, the decision is written down as
  an Architecture Decision Record in `docs/adr/`.
- **Releases** are cut according to [docs/release.md](docs/release.md).

Consensus is preferred. When consensus cannot be reached on a significant
change, maintainers decide by a simple majority of active maintainers who
participate in a vote that stays open for at least five business days.

## Communications

- **Issues** are for bugs, feature requests and tracking work.
- **Discussions** are for questions, ideas and announcements.
- **Pull requests** are for reviewing specific changes.
- **Security reports** go through [SECURITY.md](SECURITY.md), never public
  channels.
- **Code of conduct reports** go to the maintainers listed in
  [MAINTAINERS.md](MAINTAINERS.md).

## Releases and versioning

The version of a release equals the KServe version it targets: KServe
`v0.21.1` corresponds to KServe UI `v0.21.1`. The rules, branches and release
steps are described in [docs/release.md](docs/release.md).

## Changes to this document

Changes to governance require a pull request approved by at least two
maintainers and no objection from another maintainer within five business
days.
