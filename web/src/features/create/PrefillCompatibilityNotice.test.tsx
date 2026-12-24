// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import type { Capacity } from '@/api/types'
import { prefillCompatibilityWarnings } from './PrefillCompatibilityNotice'

const noGpuCapacity: Capacity = {
  resources: [],
  dra: { groupVersion: 'resource.k8s.io/v1', deviceClasses: [] },
}

const gpuCapacity: Capacity = {
  resources: [
    {
      resource: 'nvidia.com/gpu',
      allocatable: 2,
      allocated: 1,
      free: 1,
      products: ['NVIDIA-A100'],
      taints: [],
      nodes: [{ name: 'gpu-1', allocatable: 2, allocated: 1, free: 1, product: 'NVIDIA-A100' }],
    },
  ],
  dra: { groupVersion: 'resource.k8s.io/v1', deviceClasses: [] },
}

function values(prefill: Record<string, unknown>, extraSpec: Record<string, unknown> = {}) {
  return {
    apiVersion: 'serving.kserve.io/v1alpha2',
    kind: 'LLMInferenceService',
    spec: { model: { uri: 'hf://demo' }, prefill, ...extraSpec },
  }
}

describe('prefillCompatibilityWarnings', () => {
  it('returns nothing for single-node services', () => {
    expect(prefillCompatibilityWarnings(values({}), noGpuCapacity)).toHaveLength(1)
    expect(
      prefillCompatibilityWarnings({ spec: { model: { uri: 'hf://demo' } } }, noGpuCapacity),
    ).toEqual([])
  })

  it('warns that an empty prefill template uses the CUDA default preset on a CPU-only cluster', () => {
    const warnings = prefillCompatibilityWarnings(values({}), noGpuCapacity)
    expect(warnings.join(' ')).toMatch(/CUDA/)
    expect(warnings.join(' ')).toMatch(/default prefill preset/)
  })

  it('warns when a CUDA template is used without GPU capacity', () => {
    const warnings = prefillCompatibilityWarnings(
      values({
        template: {
          containers: [{ name: 'main', image: 'ghcr.io/llm-d/llm-d-cuda:v0.9.0' }],
        },
      }),
      noGpuCapacity,
    )
    expect(warnings.join(' ')).toMatch(/no GPU\/accelerator resources/)
  })

  it('warns when prefill requests more accelerator than is free', () => {
    const warnings = prefillCompatibilityWarnings(
      values({
        template: {
          containers: [
            {
              name: 'main',
              image: 'cpu-compatible:v1',
              resources: { requests: { 'nvidia.com/gpu': '2' } },
            },
          ],
        },
      }),
      gpuCapacity,
    )
    expect(warnings.join(' ')).toMatch(/requests 2 nvidia\.com\/gpu/)
    expect(warnings.join(' ')).toMatch(/only 1 of 2 are free/)
  })

  it('warns when a base configuration exists but the cluster has no GPU capacity', () => {
    const warnings = prefillCompatibilityWarnings(
      values({}, { baseRefs: [{ name: 'config-llm-prefill-template' }] }),
      noGpuCapacity,
    )
    expect(warnings.join(' ')).toMatch(/base configuration supplies a CPU-compatible/)
  })

  it('accepts a CPU-compatible template on a GPU cluster without requests', () => {
    expect(
      prefillCompatibilityWarnings(
        values({
          template: { containers: [{ name: 'main', image: 'cpu-compatible:v1' }] },
        }),
        gpuCapacity,
      ),
    ).toEqual([])
  })
})
