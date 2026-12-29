// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { GraphEdge, GraphNode, OwnedGraph } from '@/api/types'

export const ASSEMBLY_LAYERS = [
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
] as const

export type AssemblyLayerId = (typeof ASSEMBLY_LAYERS)[number]

const LAYER_LABELS: Record<string, string> = {
  target: 'Resource',
  workload: 'Workloads',
  pod: 'Pods and containers',
  routing: 'Inference routing',
  service: 'Services',
  route: 'Routes',
  gateway: 'Gateways',
  autoscaling: 'Autoscaling',
  config: 'Configurations',
  storage: 'Storage',
  other: 'Related resources',
}

const LAYER_DESCRIPTIONS: Record<string, string> = {
  target: 'The resource you opened and its model/configuration.',
  workload: 'Deployments, LeaderWorkerSets and other workload controllers it creates.',
  pod: 'Pods scheduled by those workloads, with their containers inside.',
  routing: 'InferencePools, InferenceModels and InferenceObjectives used for request routing.',
  service: 'Kubernetes Services and ingress resources that expose the workloads.',
  route: 'HTTPRoutes and other routes that send traffic to the service.',
  gateway: 'Gateways attached to those routes.',
  autoscaling: 'HorizontalPodAutoscalers and KEDA ScaledObjects.',
  config: 'ConfigMaps, base LLMInferenceServiceConfigs and other configuration.',
  storage: 'PersistentVolumeClaims and storage resources.',
  other: 'Other related resources.',
}

export interface AssemblyLayer {
  id: string
  label: string
  description: string
  index: number
  y: number
  count: number
  radius: number
}

export interface PositionedNode extends GraphNode {
  position: [number, number, number]
  layerIndex: number
}

export interface PositionedEdge extends GraphEdge {
  fromPosition: [number, number, number]
  toPosition: [number, number, number]
}

export interface AssemblyLayout {
  layers: AssemblyLayer[]
  nodes: PositionedNode[]
  edges: PositionedEdge[]
}

export interface AssemblyLayoutOptions {
  visibleLayers?: ReadonlySet<string> | string[]
  explode?: number
  /** Vertical distance between exploded layers at explode=1. */
  layerGap?: number
  /** Horizontal radius added per node on a layer. */
  nodeSpacing?: number
}

export function layerLabel(layer: string): string {
  return LAYER_LABELS[layer] ?? layer
}

export function layerDescription(layer: string): string {
  return LAYER_DESCRIPTIONS[layer] ?? ''
}

/** Layers present in a graph, in display order, always including target. */
export function graphLayers(graph: OwnedGraph): string[] {
  const present = new Set<string>(['target'])
  for (const node of graph.nodes) {
    present.add(node.layer || 'other')
  }
  const ordered = ASSEMBLY_LAYERS.filter((layer) => present.has(layer))
  for (const layer of present) {
    if (!ordered.includes(layer as AssemblyLayerId)) {
      ordered.push(layer as AssemblyLayerId)
    }
  }
  return ordered
}

export function defaultVisibleLayers(graph: OwnedGraph): Set<string> {
  return new Set(graphLayers(graph))
}

/**
 * Computes the exploded-assembly layout: the target sits at the origin and
 * each resource layer is stacked upward, with nodes placed on a ring.
 */
export function layoutAssembly(
  graph: OwnedGraph,
  options: AssemblyLayoutOptions = {},
): AssemblyLayout {
  const explode = Math.min(2.5, Math.max(0.2, options.explode ?? 1))
  const layerGap = options.layerGap ?? 2.1
  const nodeSpacing = options.nodeSpacing ?? 0.55
  const visibleInput = options.visibleLayers
  const visible =
    visibleInput === undefined
      ? defaultVisibleLayers(graph)
      : visibleInput instanceof Set
        ? visibleInput
        : new Set(visibleInput)

  const allLayers = graphLayers(graph)
  const layers: AssemblyLayer[] = []
  let visibleIndex = 0
  for (const id of allLayers) {
    const target = id === 'target'
    if (!target && !visible.has(id)) {
      continue
    }
    const members = target
      ? [graph.target]
      : graph.nodes.filter((node) => (node.layer || 'other') === id)
    if (!target && members.length === 0) {
      continue
    }
    const radius = Math.max(0, members.length <= 1 ? 0 : 1.2 + members.length * nodeSpacing * 0.75)
    layers.push({
      id,
      label: layerLabel(id),
      description: layerDescription(id),
      index: visibleIndex,
      y: visibleIndex * layerGap * explode,
      count: members.length,
      radius: radius * (0.75 + 0.25 * explode),
    })
    visibleIndex += 1
  }

  const positioned: PositionedNode[] = []
  const positionById = new Map<string, [number, number, number]>()
  const pushNode = (node: GraphNode, position: [number, number, number], layerIndex: number) => {
    positioned.push({ ...node, position, layerIndex })
    positionById.set(node.id, position)
  }

  for (const layer of layers) {
    const members =
      layer.id === 'target'
        ? [graph.target]
        : graph.nodes.filter((node) => (node.layer || 'other') === layer.id)
    if (layer.id === 'target') {
      pushNode(graph.target, [0, 0, 0], layer.index)
      continue
    }
    const count = members.length
    const radius = layer.radius
    members.forEach((node, index) => {
      if (count === 1 || radius === 0) {
        pushNode(node, [0, layer.y, 0], layer.index)
        return
      }
      const angle = (index / count) * Math.PI * 2 - Math.PI / 2
      pushNode(node, [Math.cos(angle) * radius, layer.y, Math.sin(angle) * radius], layer.index)
    })
  }

  const edges: PositionedEdge[] = []
  for (const edge of graph.edges) {
    const from = positionById.get(edge.from)
    const to = positionById.get(edge.to)
    if (from && to) {
      edges.push({ ...edge, fromPosition: from, toPosition: to })
    }
  }
  return { layers, nodes: positioned, edges }
}

/** State key shared by the 3D view and the 2D fallback. */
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

export function layerColor(layer: string): string {
  switch (layer) {
    case 'target':
      return '#f59e0b'
    case 'workload':
      return '#3b82f6'
    case 'pod':
      return '#06b6d4'
    case 'routing':
      return '#8b5cf6'
    case 'service':
      return '#14b8a6'
    case 'route':
      return '#6366f1'
    case 'gateway':
      return '#ec4899'
    case 'autoscaling':
      return '#f97316'
    case 'config':
      return '#84cc16'
    case 'storage':
      return '#a855f7'
    default:
      return '#64748b'
  }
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
    default:
      return '#94a3b8'
  }
}
