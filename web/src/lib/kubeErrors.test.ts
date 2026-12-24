// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import {
  explainKubeError,
  immutableSelectorRemediation,
  isImmutableSelectorError,
} from './kubeErrors'

describe('immutable selector errors', () => {
  it('recognizes selector immutability errors on controller workloads', () => {
    expect(
      isImmutableSelectorError(
        'Deployment.apps "demo-kserve" is invalid: spec.selector: Invalid value: v1.LabelSelector{...}: field is immutable',
      ),
    ).toBe(true)
    expect(
      isImmutableSelectorError(
        'StatefulSet.apps "demo" is invalid: spec.selector: Invalid value: field is immutable',
      ),
    ).toBe(true)
    expect(
      isImmutableSelectorError(
        'Deployment.apps "demo" is invalid: spec.template: field is immutable',
      ),
    ).toBe(true)
    expect(isImmutableSelectorError('configmaps "demo" is forbidden')).toBe(false)
  })

  it('returns a remediation that explains how to recreate workloads', () => {
    const error = new Error(
      'Deployment.apps "demo-kserve" is invalid: spec.selector: Invalid value: ...: field is immutable',
    )
    expect(immutableSelectorRemediation(error)).toMatch(/Recreate workloads and apply/)
    expect(explainKubeError(error)).toMatch(/KServe cannot change the selector/)
    expect(explainKubeError(new Error('some other error'))).toBe('some other error')
    expect(immutableSelectorRemediation('some other error')).toBeNull()
  })
})
