// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import { detectTransitions } from './transitions'

function llm(spec: Record<string, unknown>): Record<string, unknown> {
  return { apiVersion: 'serving.kserve.io/v1alpha2', kind: 'LLMInferenceService', spec }
}

describe('detectTransitions', () => {
  it('detects single-node to prefill/decode and the reverse', () => {
    const single = llm({ model: { uri: 'hf://demo' }, replicas: 1 })
    const pd = llm({ model: { uri: 'hf://demo' }, replicas: 1, prefill: { replicas: 1 } })
    expect(detectTransitions('LLMInferenceService', single, pd).map((t) => t.id)).toEqual([
      'single-to-pd',
    ])
    expect(detectTransitions('LLMInferenceService', pd, single).map((t) => t.id)).toEqual([
      'pd-to-single',
    ])
  })

  it('does not treat prefill replicas, templates or labels as topology changes', () => {
    const before = llm({
      prefill: { replicas: 1, template: { containers: [{ name: 'main', image: 'cpu:v1' }] } },
      replicas: 2,
      template: { nodeSelector: { zone: 'a' } },
    })
    const after = llm({
      prefill: { replicas: 3, template: { containers: [{ name: 'main', image: 'cpu:v2' }] } },
      replicas: 4,
      template: { nodeSelector: { zone: 'b' } },
    })
    expect(detectTransitions('LLMInferenceService', before, after)).toEqual([])
    const addedLabels = llm({ ...(before.spec as Record<string, unknown>) })
    expect(detectTransitions('LLMInferenceService', before, addedLabels)).toEqual([])
  })

  it('detects multi-node worker topology changes', () => {
    const single = llm({ replicas: 1 })
    const worker = llm({ replicas: 1, worker: { replicas: 2 } })
    expect(detectTransitions('LLMInferenceService', single, worker).map((t) => t.id)).toEqual([
      'worker-added',
    ])
    expect(detectTransitions('LLMInferenceService', worker, single).map((t) => t.id)).toEqual([
      'worker-removed',
    ])
  })

  it('returns no transitions for other kinds', () => {
    const object = { spec: { prefill: {} } }
    expect(detectTransitions('InferenceService', {}, object)).toEqual([])
  })
})
