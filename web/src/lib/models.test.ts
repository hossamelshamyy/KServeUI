// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import type { Allocations, KubeResource } from '@/api/types'
import {
  buildModelRows,
  estimateInferenceServiceRequests,
  estimateLlmInferenceServiceRequests,
  requestsFromMap,
  sumModelRequests,
  withEstimatedRequests,
} from './models'

const isvc = (name: string, spec: Record<string, unknown> = {}, ready = true): KubeResource => ({
  metadata: { name, namespace: 'team-a', creationTimestamp: '2026-12-22T00:00:00Z' },
  spec,
  status: { conditions: [{ type: 'Ready', status: ready ? 'True' : 'False' }] },
})

const llm = (name: string, spec: Record<string, unknown> = {}): KubeResource => ({
  metadata: { name, namespace: 'team-b', creationTimestamp: '2026-12-22T00:00:00Z' },
  spec,
  status: { conditions: [{ type: 'Ready', status: 'True' }] },
})

const allocations: Allocations = {
  capacity: {
    cpu: 8000,
    memory: 16 * 1024 ** 3,
    accelerators: { 'nvidia.com/gpu': 2 },
    nodes: [],
  },
  allocated: { cpu: 3000, memory: 6 * 1024 ** 3, accelerators: { 'nvidia.com/gpu': 1 } },
  namespaces: [],
  workloads: [
    {
      kind: 'InferenceService',
      namespace: 'team-a',
      name: 'model-a',
      requests: { cpu: 1000, memory: 2 * 1024 ** 3, accelerators: { 'nvidia.com/gpu': 1 } },
      pods: 2,
      readyPods: 1,
    },
    {
      kind: 'LLMInferenceService',
      namespace: 'team-b',
      name: 'llm-a',
      requests: { cpu: 2000, memory: 4 * 1024 ** 3 },
      pods: 1,
      readyPods: 1,
    },
  ],
  quotas: [],
}

describe('model requests', () => {
  it('parses request maps', () => {
    expect(
      requestsFromMap({
        cpu: '500m',
        memory: '1Gi',
        'nvidia.com/gpu': '1',
        'ephemeral-storage': '10Gi',
      }),
    ).toEqual({
      cpu: 500,
      memory: 1024 ** 3,
      accelerators: { 'nvidia.com/gpu': 1 },
    })
    expect(requestsFromMap(null)).toEqual({ cpu: 0, memory: 0 })
  })

  it('estimates InferenceService requests from model resources times minReplicas', () => {
    expect(
      estimateInferenceServiceRequests(
        isvc('a', {
          predictor: {
            minReplicas: 3,
            model: {
              resources: {
                requests: { cpu: '500m', memory: '1Gi', 'nvidia.com/gpu': '1' },
              },
            },
          },
        }),
      ),
    ).toEqual({
      cpu: 1500,
      memory: 3 * 1024 ** 3,
      accelerators: { 'nvidia.com/gpu': 3 },
    })
    // Missing minReplicas counts as one, and scale-to-zero requests nothing.
    expect(
      estimateInferenceServiceRequests(
        isvc('a', {
          predictor: { model: { resources: { requests: { cpu: '1' } } } },
        }),
      ),
    ).toEqual({ cpu: 1000, memory: 0 })
    expect(
      estimateInferenceServiceRequests(
        isvc('a', {
          predictor: {
            minReplicas: 0,
            model: { resources: { requests: { cpu: '1' } } },
          },
        }),
      ),
    ).toEqual({ cpu: 0, memory: 0 })
  })

  it('estimates LLMInferenceService requests from container requests times replicas', () => {
    const resource = llm('a', {
      replicas: 2,
      template: {
        containers: [
          { name: 'main', resources: { requests: { cpu: '2', memory: '4Gi' } } },
          { name: 'sidecar', resources: { requests: { cpu: '250m', memory: '256Mi' } } },
        ],
      },
    })
    expect(estimateLlmInferenceServiceRequests(resource)).toEqual({
      cpu: 4500,
      memory: 2 * (4 * 1024 ** 3 + 256 * 1024 ** 2),
    })
    // Missing replicas counts as one.
    const single = llm('b', {
      template: { containers: [{ resources: { requests: { cpu: '1' } } }] },
    })
    expect(estimateLlmInferenceServiceRequests(single)).toEqual({ cpu: 1000, memory: 0 })
  })
})

describe('buildModelRows', () => {
  it('joins model lists with workloads by kind, namespace and name', () => {
    const rows = buildModelRows(
      [
        isvc('model-a', {
          predictor: { model: { modelFormat: { name: 'sklearn' } } },
        }),
        isvc('idle', { predictor: { model: { storageUri: 's3://models/idle' } } }, false),
      ],
      [llm('llm-a', { model: { uri: 'hf://meta-llama/demo' } })],
      allocations,
    )
    expect(rows).toHaveLength(3)
    const modelA = rows.find((row) => row.name === 'model-a')!
    expect(modelA).toMatchObject({
      kind: 'InferenceService',
      namespace: 'team-a',
      status: { level: 'ready' },
      pods: 2,
      readyPods: 1,
      requests: { cpu: 1000, memory: 2 * 1024 ** 3, accelerators: { 'nvidia.com/gpu': 1 } },
      summary: 'sklearn',
      estimated: false,
    })
    const llmA = rows.find((row) => row.name === 'llm-a')!
    expect(llmA).toMatchObject({
      kind: 'LLMInferenceService',
      namespace: 'team-b',
      requests: { cpu: 2000, memory: 4 * 1024 ** 3 },
      summary: 'hf://meta-llama/demo',
    })
    const idle = rows.find((row) => row.name === 'idle')!
    expect(idle).toMatchObject({
      status: { level: 'not-ready' },
      pods: 0,
      readyPods: 0,
      requests: { cpu: 0, memory: 0 },
      summary: 's3://models/idle',
    })
    expect(idle.requests.accelerators).toBeUndefined()
  })

  it('sums requests and builds estimates when allocations are unavailable', () => {
    const rows = buildModelRows(
      [
        isvc('a', {
          predictor: {
            minReplicas: 2,
            model: {
              modelFormat: { name: 'sklearn' },
              resources: { requests: { cpu: '250m', memory: '512Mi' } },
            },
          },
        }),
      ],
      [
        llm('b', {
          replicas: 2,
          template: { containers: [{ resources: { requests: { cpu: '1' } } }] },
        }),
      ],
      undefined,
    )
    expect(sumModelRequests(rows)).toEqual({ cpu: 0, memory: 0 })

    const estimated = withEstimatedRequests(rows)
    expect(estimated.every((row) => row.estimated)).toBe(true)
    expect(estimated.map((row) => row.requests)).toEqual([
      { cpu: 500, memory: 1024 ** 3 },
      { cpu: 2000, memory: 0 },
    ])
    expect(sumModelRequests(estimated)).toEqual({ cpu: 2500, memory: 1024 ** 3 })
  })
})
