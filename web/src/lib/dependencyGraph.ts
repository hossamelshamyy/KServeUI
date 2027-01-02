// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { MarkerType, Position, type Edge, type Node } from '@xyflow/react'

import type { GraphNode, OwnedGraph } from '@/api/types'

export interface DependencyNodeData extends Record<string, unknown> {
  graphNode: GraphNode
  layer: string
  stateLabel: string
}

export type DependencyFlowNode = Node<DependencyNodeData, 'dependency'>
export type DependencyFlowEdge = Edge

export interface DependencyFlowLayout {
  nodes: DependencyFlowNode[]
  edges: DependencyFlowEdge[]
}

const NODE_WIDTH = 236
const NODE_HEIGHT = 78
const COLUMN_GAP = 300
const ROW_GAP = 34

const LAYER_LABELS: Record<string, string> = {
  target: 'Resource',
  workload: 'Workloads',
  pod: 'Pods',
  routing: 'Inference routing',
  service: 'Services',
  route: 'Routes',
  gateway: 'Gateways',
  autoscaling: 'Autoscaling',
  config: 'Configuration',
  storage: 'Storage',
  other: 'Related resources',
}

const LAYER_ORDER = [
  'target',
  'workload',
  'pod',
  'routing',
  'service',
  'route',
  'gateway',
  'autoscaling',
  'config',
  'storage',
  'other',
]

export function nodeStateColor(state: string): string {
  switch (state) {
    case 'ready':
    case 'running':
    case 'succeeded':
      return '#16a34a'
    case 'not-ready':
    case 'failed':
      return '#dc2626'
    case 'pending':
      return '#d97706'
    default:
      return '#64748b'
  }
}

export function nodeStateLabel(state: string): string {
  switch (state) {
    case 'ready':
      return 'Ready'
    case 'not-ready':
      return 'Not ready'
    case 'running':
      return 'Running'
    case 'pending':
      return 'Pending'
    case 'failed':
      return 'Failed'
    case 'succeeded':
      return 'Succeeded'
    default:
      return 'Unknown'
  }
}

export function layerLabel(layer: string): string {
  return LAYER_LABELS[layer] ?? layer
}

export function edgeColor(type: string): string {
  switch (type) {
    case 'owner':
      return '#f59e0b'
    case 'selector':
      return '#3b82f6'
    case 'service':
      return '#14b8a6'
    case 'route':
      return '#ec4899'
    case 'pool':
      return '#8b5cf6'
    case 'scale':
      return '#f97316'
    case 'config':
      return '#84cc16'
    case 'backend':
      return '#0ea5e9'
    case 'reference':
      return '#a855f7'
    default:
      return '#94a3b8'
  }
}

/**
 * Converts an owned-resource graph into a tiered, left-to-right React Flow
 * graph. The backend assigns tiers (target, KServe CRDs, Gateway API,
 * native Kubernetes resources, pods) so the layout stays organized and does
 * not depend on arbitrary traversal order.
 */
export function buildDependencyFlow(graph: OwnedGraph): DependencyFlowLayout {
  const allNodes = [graph.target, ...graph.nodes]
  const ids = new Set(allNodes.map((node) => node.id))
  const columns = new Map<number, GraphNode[]>()
  for (const node of allNodes) {
    const tier = node.id === graph.target.id ? 0 : (node.tier ?? 1)
    const column = columns.get(tier) ?? []
    column.push(node)
    columns.set(tier, column)
  }
  for (const column of columns.values()) {
    column.sort((left, right) => {
      const leftLayer = LAYER_ORDER.indexOf(left.layer || 'other')
      const rightLayer = LAYER_ORDER.indexOf(right.layer || 'other')
      if (leftLayer !== rightLayer) {
        return leftLayer - rightLayer
      }
      if (left.kind !== right.kind) {
        return left.kind.localeCompare(right.kind)
      }
      return left.name.localeCompare(right.name)
    })
  }

  const flowNodes: DependencyFlowNode[] = []
  const sortedTiers = Array.from(columns.keys()).sort((a, b) => a - b)
  for (const tier of sortedTiers) {
    const column = columns.get(tier) ?? []
    const columnHeight = column.length * NODE_HEIGHT + (column.length - 1) * ROW_GAP
    column.forEach((node, index) => {
      const y = index * (NODE_HEIGHT + ROW_GAP) - columnHeight / 2 + NODE_HEIGHT / 2
      flowNodes.push({
        id: node.id,
        type: 'dependency',
        position: { x: tier * COLUMN_GAP, y },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        data: {
          graphNode: node,
          layer: node.layer || 'other',
          stateLabel: nodeStateLabel(node.state),
        },
        style: { width: NODE_WIDTH },
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
      })
    })
  }

  const flowEdges: DependencyFlowEdge[] = graph.edges
    .filter((edge) => ids.has(edge.from) && ids.has(edge.to))
    .map((edge, index) => ({
      id: `${edge.from}->${edge.to}:${edge.type}:${index}`,
      source: edge.from,
      target: edge.to,
      label: edge.type,
      type: 'smoothstep',
      animated: edge.type === 'owner',
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: edgeColor(edge.type),
        width: 18,
        height: 18,
      },
      style: { stroke: edgeColor(edge.type), strokeWidth: 1.5 },
      labelStyle: { fill: 'var(--ks-neutral-dark)', fontSize: 10, fontWeight: 600 },
      labelBgStyle: { fill: 'var(--ks-card)', fillOpacity: 0.9 },
    }))

  return { nodes: flowNodes, edges: flowEdges }
}

export function graphNodeNames(graph: OwnedGraph): Map<string, string> {
  const names = new Map<string, string>()
  names.set(graph.target.id, `${graph.target.kind}/${graph.target.name}`)
  for (const node of graph.nodes) {
    names.set(node.id, `${node.kind}/${node.name}`)
  }
  return names
}
