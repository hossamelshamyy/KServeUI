// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import type { KubeResource } from '@/api/types'
import {
  countStatuses,
  resourceAge,
  resourceStatus,
  resourceSummary,
  resourceUrl,
} from './resource'
import { kserveMinorMatches, minorVersion } from './version'

const isvc = (
  name: string,
  ready: 'True' | 'False' | 'Unknown' | null,
  spec: Record<string, unknown> = {},
): KubeResource => ({
  apiVersion: 'serving.kserve.io/v1beta1',
  kind: 'InferenceService',
  metadata: { name, namespace: 'default', creationTimestamp: '2026-12-22T00:00:00Z' },
  spec,
  status: {
    url: `http://${name}.default.example.com`,
    conditions: ready ? [{ type: 'Ready', status: ready, reason: 'Ready' }] : [],
  },
})

describe('resourceStatus', () => {
  it('maps the Ready condition to ready, not ready and unknown', () => {
    expect(resourceStatus(isvc('a', 'True'))).toMatchObject({ level: 'ready', label: 'Ready' })
    expect(resourceStatus(isvc('b', 'False'))).toMatchObject({
      level: 'not-ready',
      label: 'Not ready',
    })
    expect(resourceStatus(isvc('c', 'Unknown'))).toMatchObject({ level: 'unknown' })
    expect(resourceStatus(isvc('d', null))).toMatchObject({ level: 'unknown', label: 'Unknown' })
    expect(resourceStatus(undefined)).toMatchObject({ level: 'unknown' })
  })

  it('counts statuses for summaries', () => {
    const counts = countStatuses([
      isvc('a', 'True'),
      isvc('b', 'True'),
      isvc('c', 'False'),
      isvc('d', null),
    ])
    expect(counts).toEqual({ total: 4, ready: 2, notReady: 1, unknown: 1 })
  })
})

describe('resourceAge', () => {
  const object: KubeResource = { metadata: { creationTimestamp: '2026-12-22T00:00:00Z' } }
  const base = Date.parse('2026-12-22T00:00:00Z')

  it('formats seconds, minutes, hours and days', () => {
    expect(resourceAge(object, base + 42_000)).toBe('42s')
    expect(resourceAge(object, base + 5 * 60_000)).toBe('5m')
    expect(resourceAge(object, base + 3 * 3_600_000)).toBe('3h')
    expect(resourceAge(object, base + 2 * 86_400_000)).toBe('2d')
  })

  it('returns an empty string without a valid timestamp', () => {
    expect(resourceAge({}, base)).toBe('')
    expect(resourceAge({ metadata: { creationTimestamp: 'not-a-date' } }, base)).toBe('')
  })
})

describe('resourceSummary', () => {
  it('summarises InferenceServices by model format and runtime', () => {
    const object = isvc('a', 'True', {
      predictor: { model: { modelFormat: { name: 'sklearn' }, runtime: 'kserve-sklearnserver' } },
    })
    expect(resourceSummary('InferenceService', object)).toBe('sklearn · kserve-sklearnserver')
    expect(resourceUrl(object)).toBe('http://a.default.example.com')
  })

  it('summarises runtimes, storage containers and LLM services', () => {
    expect(
      resourceSummary('ClusterServingRuntime', {
        spec: { supportedModelFormats: [{ name: 'sklearn' }, { name: 'xgboost' }] },
      }),
    ).toBe('sklearn, xgboost')
    expect(
      resourceSummary('ClusterStorageContainer', {
        spec: { supportedStorageTypes: ['s3', 'pvc'] },
      }),
    ).toBe('s3, pvc')
    expect(
      resourceSummary('LLMInferenceService', {
        spec: { model: { uri: 'hf://meta-llama/Llama-3.1-8B-Instruct' } },
        status: { addresses: [{ url: 'https://llm.example.com' }] },
      }),
    ).toBe('hf://meta-llama/Llama-3.1-8B-Instruct')
    expect(resourceUrl({ status: { addresses: [{ url: 'https://llm.example.com' }] } })).toBe(
      'https://llm.example.com',
    )
  })
})

describe('version helpers', () => {
  it('compares KServe compatibility on major.minor', () => {
    expect(minorVersion('v0.21.1')).toBe('0.21')
    expect(kserveMinorMatches('v0.21.0', 'v0.21.0')).toBe(true)
    expect(kserveMinorMatches('v0.21.1', 'v0.21.0')).toBe(true)
    expect(kserveMinorMatches('v0.20.0', 'v0.21.0')).toBe(false)
    expect(kserveMinorMatches(undefined, 'v0.21.0')).toBe(false)
  })
})
