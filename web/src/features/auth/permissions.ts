// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { ResourceRule } from '@/api/types'
import { normalizeGroup } from '@/lib/catalog'

/**
 * Checks whether the resource rules returned by SelfSubjectRulesReview allow
 * an action. Rules can use "*" for verbs, API groups, resources and names;
 * a rule with resourceNames only allows those names.
 */
export function ruleAllows(
  rules: ResourceRule[],
  verb: string,
  group: string,
  resource: string,
  name?: string,
): boolean {
  const wantedGroup = normalizeGroup(group)
  for (const rule of rules) {
    const verbs = rule.verbs ?? []
    if (!verbs.some((v) => v === verb || v === '*')) {
      continue
    }
    const groups = rule.apiGroups ?? []
    const groupMatches = groups.some(
      (g) => g === '*' || normalizeGroup(g) === wantedGroup || (wantedGroup === '' && g === ''),
    )
    if (!groupMatches) {
      continue
    }
    const resources = rule.resources ?? []
    const resourceMatches = resources.some((r) => r === '*' || r === resource)
    if (!resourceMatches) {
      continue
    }
    const names = rule.resourceNames ?? []
    if (names.length > 0 && (!name || !names.includes(name))) {
      continue
    }
    return true
  }
  return false
}

/** Convenience wrapper for components. */
export function canDo(
  rules: ResourceRule[],
  verb: string,
  group: string,
  resource: string,
  name?: string,
): boolean {
  return ruleAllows(rules, verb, group, resource, name)
}
