// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import type { GraphNode, OwnedGraph } from '@/api/types'
import {
  buildDependencyFlow,
  graphNodeNames,
  layerLabel,
  nodeStateColor,
  nodeStateLabel,
} from './dependencyGraph'

function graphNode(id: string, layer: string, kind = 'Deployment'): GraphNode {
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
    graphNode('deployment', 'workload'),
    graphNode('pod', 'pod', 'Pod'),
    graphNode('service', 'service', 'Service'),
    graphNode('orphan', 'config', 'ConfigMap'),
  ],
  edges: [
    { from: 'target', to: 'deployment', type: 'owner' },
    { from: 'deployment', to: 'pod', type: 'selector' },
    { from: 'service', to: 'pod', type: 'service' },
    { from: 'target', to: 'service', type: 'owner' },
  ],
}

describe('dependency graph layout', () => {
  it('lays out nodes left-to-right by dependency depth from the target', () => {
    const layout = buildDependencyFlow(graph)
    const byId = new Map(layout.nodes.map((node) => [node.id, node]))
    expect(byId.get('target')?.position.x).toBe(0)
    expect(byId.get('deployment')?.position.x).toBe(300)
    expect(byId.get('service')?.position.x).toBe(300)
    expect(byId.get('pod')?.position.x).toBe(600)
    // Unreachable nodes still appear in the graph.
    expect(byId.get('orphan')?.position.x).toBe(300)
    expect(layout.nodes).toHaveLength(5)
    expect(layout.edges).toHaveLength(4)
    expect(layout.edges.find((edge) => edge.source === 'deployment')?.label).toBe('selector')
    expect(layout.edges.find((edge) => edge.source === 'target')?.animated).toBe(true)
  })

  it('computes names, labels and state colors', () => {
    expect(graphNodeNames(graph).get('pod')).toBe('Pod/pod')
    expect(layerLabel('config')).toBe('Configuration')
    expect(nodeStateLabel('not-ready')).toBe('Not ready')
    expect(nodeStateLabel('failed')).toBe('Failed')
    expect(nodeStateColor('ready')).toBe('#16a34a')
    expect(nodeStateColor('pending')).toBe('#d97706')
  })
})
