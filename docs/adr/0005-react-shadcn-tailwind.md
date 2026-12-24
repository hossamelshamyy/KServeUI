# 0005. React with shadcn/ui and Tailwind CSS

- **Status:** accepted
- **Date:** 2026-12-22
- **Deciders:** project founders

## Context

The frontend must match the KServe documentation site's colours, typography
and card style, support light and dark themes, be accessible and be easy for
new contributors to extend. The KServe documentation site is a Docusaurus site
using Infima and its own theme stylesheet; the design tokens are already CSS
custom properties there.

Options considered:

- **Mantine** or **PatternFly**: batteries included, heavier, harder to mirror
  the KServe tokens exactly.
- **shadcn/ui with Tailwind CSS**: components are copied into the repository,
  styled with CSS variables, and accessible through Radix primitives.

## Decision

Use React 19 with TypeScript and Vite, styled with Tailwind CSS v4, with
shadcn/ui components (Radix primitives copied into `web/src/design-system`).
Design tokens are CSS custom properties in
`web/src/design-system/tokens.css`, with light values at `:root` and dark
values under `[data-theme='dark']`, mapped into Tailwind through `@theme
inline`. TanStack Query, Router and Table cover data fetching, routing and
tables. Forms use a small schema-driven engine instead of a form library, so
that the whole resource object stays in the store and unknown fields survive
edits.

The web toolchain targets Node 22 LTS (`.nvmrc`), which Vitest 4 and jsdom 27
require. Vite stays on version 6.

## Consequences

- The theme is a set of ~50 tokens; matching the KServe documentation site is
  a matter of values, not of fighting a component library.
- Components live in our repository and are reviewed like any other code.
- Tailwind v4 needs no `tailwind.config.js`; theme mapping is in `index.css`.
- The form engine and its schema preprocessing are project-owned code and need
  their own tests.
