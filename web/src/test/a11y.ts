// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import * as axe from 'axe-core'

/**
 * Runs axe against a rendered container and throws with a readable summary
 * when violations are found. Color contrast is disabled because jsdom has no
 * layout engine; contrast is checked by the token tests instead.
 */
export async function expectNoA11yViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container, {
    rules: {
      'color-contrast': { enabled: false },
      // Component tests render fragments; page landmarks are checked by the page layout.
      region: { enabled: false },
    },
  })
  if (results.violations.length > 0) {
    const summary = results.violations
      .map(
        (violation) =>
          `${violation.id}: ${violation.help} [${violation.nodes
            .map((node) => node.target.join(' '))
            .join(', ')}]`,
      )
      .join('; ')
    throw new Error(`Accessibility violations: ${summary}`)
  }
}
