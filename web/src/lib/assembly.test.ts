// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import type { GraphNode, OwnedGraph } from '@/api/types'
import {
  defaultVisibleLayers,
  graphLayers,
  layoutAssembly,
  nodeStateColor,
  nodeStateLabel,
} from './assembly'

function node(id: string, layer: string, kind = 'Deployment'): GraphNode {
  return {
    id,
    group: 'apps',
    version: 'v1',
    resource: 'deployments',
    kind,
    namespace: 'default',
    name: id,
    layer,
    state: 'ready',
  }
}

const graph: OwnedGraph = {
  target: {
    id: 'target',
    group: 'serving.kserve.io',
    version: 'v1beta1',
    resource: 'inferenceservices',
    kind: 'InferenceService',
    namespace: 'default',
    name: 'iris',
    layer: 'target',
    state: 'ready',
  },
  nodes: [
    node('a', 'workload'),
    node('b', 'workload'),
    node('p1', 'pod', 'Pod'),
    node('svc', 'service', 'Service'),
  ],
  edges: [
    { from: 'target', to: 'a', type: 'owner' },
    { from: 'a', to: 'p1', type: 'selector' },
    { from: 'svc', to: 'p1', type: 'service' },
  ],
}

describe('assembly layout', () => {
  it('orders layers and always includes the target', () => {
    expect(graphLayers(graph)).toEqual(['target', 'workload', 'pod', 'service'])
    expect(Array.from(defaultVisibleLayers(graph))).toEqual([
      'target',
      'workload',
      'pod',
      'service',
    ])
  })

  it('places the target at the origin and stacks visible layers upward', () => {
    const layout = layoutAssembly(graph)
    expect(layout.layers.map((layer) => layer.id)).toEqual(['target', 'workload', 'pod', 'service'])
    expect(layout.layers.map((layer) => layer.y)).toEqual([0, 2.1, 4.2, expect.closeTo(6.3)])
    const target = layout.nodes.find((item) => item.id === 'target')
    expect(target?.position).toEqual([0, 0, 0])
    const workloads = layout.nodes.filter((item) => item.layer === 'workload')
    expect(workloads).toHaveLength(2)
    expect(workloads[0].position[1]).toBeCloseTo(2.1)
    expect(workloads[0].position).not.toEqual(workloads[1].position)
  })

  it('explodes layers farther apart and hides layers that are toggled off', () => {
    const exploded = layoutAssembly(graph, { explode: 2 })
    expect(exploded.layers.map((layer) => layer.y)).toEqual([0, 4.2, 8.4, expect.closeTo(12.6)])
    const hidden = layoutAssembly(graph, { visibleLayers: ['pod'] })
    expect(hidden.layers.map((layer) => layer.id)).toEqual(['target', 'pod'])
    expect(hidden.nodes.some((item) => item.layer === 'workload')).toBe(false)
    expect(hidden.edges).toEqual([])
  })

  it('keeps edges only between visible nodes', () => {
    const layout = layoutAssembly(graph)
    expect(layout.edges).toHaveLength(3)
    const edge = layout.edges.find((item) => item.from === 'a')
    expect(edge?.toPosition[1]).toBeCloseTo(4.2)
    const hidden = layoutAssembly(graph, { visibleLayers: ['workload', 'pod'] })
    expect(hidden.edges.map((item) => item.type).sort()).toEqual(['owner', 'selector'])
  })

  it('maps states to consistent colors and labels', () => {
    expect(nodeStateLabel('ready')).toBe('Ready')
    expect(nodeStateLabel('failed')).toBe('Failed')
    expect(nodeStateLabel('something')).toBe('Unknown')
    expect(nodeStateColor('not-ready')).toBe('#dc2626')
    expect(nodeStateColor('ready')).toBe('#16a34a')
  })
})
