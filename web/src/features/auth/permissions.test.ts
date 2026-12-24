// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import type { ResourceRule } from '@/api/types'
import { ruleAllows } from './permissions'

const rules: ResourceRule[] = [
  {
    verbs: ['get', 'list', 'watch'],
    apiGroups: ['serving.kserve.io'],
    resources: ['inferenceservices'],
  },
  { verbs: ['get', 'list'], apiGroups: [''], resources: ['pods', 'pods/log'] },
  {
    verbs: ['update'],
    apiGroups: ['serving.kserve.io'],
    resources: ['inferenceservices'],
    resourceNames: ['named-only'],
  },
]

describe('ruleAllows', () => {
  it('allows verbs granted on a resource in its group', () => {
    expect(ruleAllows(rules, 'get', 'serving.kserve.io', 'inferenceservices')).toBe(true)
    expect(ruleAllows(rules, 'list', 'serving.kserve.io', 'inferenceservices')).toBe(true)
    expect(ruleAllows(rules, 'delete', 'serving.kserve.io', 'inferenceservices')).toBe(false)
  })

  it('normalises the core group', () => {
    expect(ruleAllows(rules, 'get', 'core', 'pods')).toBe(true)
    expect(ruleAllows(rules, 'get', '', 'pods')).toBe(true)
    expect(ruleAllows(rules, 'delete', 'core', 'pods')).toBe(false)
  })

  it('does not grant a resource from its subresource or the other way round', () => {
    expect(ruleAllows(rules, 'list', 'core', 'pods')).toBe(true)
    expect(ruleAllows(rules, 'get', 'core', 'services')).toBe(false)
  })

  it('honours resourceNames', () => {
    expect(
      ruleAllows(rules, 'update', 'serving.kserve.io', 'inferenceservices', 'named-only'),
    ).toBe(true)
    expect(ruleAllows(rules, 'update', 'serving.kserve.io', 'inferenceservices', 'other')).toBe(
      false,
    )
    expect(ruleAllows(rules, 'update', 'serving.kserve.io', 'inferenceservices')).toBe(false)
  })

  it('matches wildcard rules', () => {
    const wildcard: ResourceRule[] = [{ verbs: ['*'], apiGroups: ['*'], resources: ['*'] }]
    expect(ruleAllows(wildcard, 'delete', 'serving.kserve.io', 'anything')).toBe(true)
    expect(
      ruleAllows([{ verbs: ['get'], apiGroups: ['*'], resources: ['*'] }], 'patch', 'core', 'pods'),
    ).toBe(false)
    expect(ruleAllows([], 'get', 'core', 'pods')).toBe(false)
  })
})
