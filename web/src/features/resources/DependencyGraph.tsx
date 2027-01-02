// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import '@xyflow/react/dist/style.css'

import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type NodeProps,
} from '@xyflow/react'
import { Link } from '@tanstack/react-router'
import { Box, Network } from 'lucide-react'
import { useMemo, useState } from 'react'

import { useOwnedGraph } from '@/api/hooks'
import {
  groupSegment,
  namespaceSegment,
  type GraphNode,
  type Gvr,
  type OwnedGraph,
} from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import { QueryError } from '@/features/common/QueryError'
import {
  buildDependencyFlow,
  graphNodeNames,
  layerLabel,
  nodeStateColor,
  nodeStateLabel,
  type DependencyFlowNode,
} from '@/lib/dependencyGraph'

function DependencyNodeView({ data, selected }: NodeProps<DependencyFlowNode>) {
  const node = data.graphNode
  const color = node.layer === 'target' ? '#3371e3' : nodeStateColor(node.state)
  return (
    <div
      className={`w-[236px] rounded-card border bg-card px-3 py-2 text-left shadow-card transition-shadow ${
        selected ? 'border-primary ring-2 ring-primary/30' : 'border-border'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!size-2 !border-0 !bg-border" />
      <div className="flex items-center gap-2">
        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <span className="min-w-0 flex-1 truncate text-[10px] font-semibold tracking-wide text-neutral-dark uppercase">
          {node.kind}
        </span>
        <span className="shrink-0 rounded-badge bg-neutral-light px-1.5 py-0.5 text-[9px] font-semibold text-neutral-dark">
          {layerLabel(data.layer)}
        </span>
      </div>
      <p className="mt-1 truncate text-sm font-bold" title={node.name}>
        {node.name}
      </p>
      <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-neutral-dark">
        <span className="truncate font-mono" title={`${node.group || 'core'}/${node.version}`}>
          {node.group || 'core'}/{node.version}
        </span>
        <span className="shrink-0 font-semibold" style={{ color }}>
          {data.stateLabel}
        </span>
      </div>
      {node.detail && (
        <p className="mt-1 truncate text-[10px] text-neutral-dark" title={node.detail}>
          {node.detail}
        </p>
      )}
      <Handle type="source" position={Position.Right} className="!size-2 !border-0 !bg-border" />
    </div>
  )
}

const nodeTypes = { dependency: DependencyNodeView }

function GraphFallback({ graph }: { graph: OwnedGraph }) {
  const names = useMemo(() => graphNodeNames(graph), [graph])
  const nodes = [graph.target, ...graph.nodes]
  return (
    <details className="rounded-card border border-border bg-card p-4">
      <summary className="cursor-pointer text-sm font-bold">
        Accessible dependency table ({nodes.length} resources, {graph.edges.length} relationships)
      </summary>
      <div className="mt-4 flex flex-col gap-5">
        <div className="overflow-x-auto">
          <Table aria-label="Dependency graph resources">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Kind</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Namespace</TableHead>
                <TableHead>Layer</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Detail</TableHead>
                <TableHead>Containers</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {nodes.map((node) => (
                <TableRow key={node.id}>
                  <TableCell>
                    <Badge variant="secondary">{node.kind}</Badge>
                  </TableCell>
                  <TableCell className="font-semibold break-all">{node.name}</TableCell>
                  <TableCell className="font-mono text-xs text-neutral-dark">
                    {node.namespace || '—'}
                  </TableCell>
                  <TableCell className="text-neutral-dark">
                    {layerLabel(node.layer || 'other')}
                  </TableCell>
                  <TableCell>{nodeStateLabel(node.state)}</TableCell>
                  <TableCell className="text-neutral-dark">{node.detail || '—'}</TableCell>
                  <TableCell className="text-neutral-dark">
                    {(node.containers ?? []).length > 0
                      ? (node.containers ?? [])
                          .map(
                            (container) =>
                              `${container.name} (${container.ready ? 'ready' : 'not ready'})`,
                          )
                          .join(', ')
                      : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div>
          <h3 className="text-sm font-bold">Relationships</h3>
          {graph.edges.length === 0 ? (
            <p className="mt-1 text-sm text-neutral-dark">
              No dependency relationships were found yet.
            </p>
          ) : (
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm text-neutral-dark">
              {graph.edges.map((edge, index) => (
                <li key={`${edge.from}-${edge.to}-${edge.type}-${index}`}>
                  {names.get(edge.from) ?? edge.from} → {names.get(edge.to) ?? edge.to}{' '}
                  <span className="font-mono text-xs">({edge.type})</span>
                  {edge.evidence ? ` — ${edge.evidence}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </details>
  )
}

function NodeInspector({
  node,
  targetId,
  onClose,
}: {
  node: GraphNode | null
  targetId: string | undefined
  onClose: () => void
}) {
  if (!node) {
    return (
      <Card className="h-fit">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Network aria-hidden="true" className="size-4 text-primary" />
            Inspector
          </CardTitle>
          <CardDescription>
            Select a resource in the dependency graph to inspect its state and relationship details.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }
  const color = nodeStateColor(node.state)
  return (
    <Card className="h-fit">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardDescription>{layerLabel(node.layer || 'other')}</CardDescription>
            <CardTitle className="break-all">{node.name}</CardTitle>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-0 text-sm">
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary">{node.kind}</Badge>
          <Badge variant="outline">
            <span
              className="mr-1 inline-block size-1.5 rounded-full"
              style={{ backgroundColor: color }}
            />
            {nodeStateLabel(node.state)}
          </Badge>
        </div>
        {node.detail && <p className="text-neutral-dark">{node.detail}</p>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-neutral-dark">API group</dt>
          <dd className="break-all font-mono">{node.group || 'core'}</dd>
          <dt className="text-neutral-dark">Version</dt>
          <dd className="font-mono">{node.version}</dd>
          <dt className="text-neutral-dark">Resource</dt>
          <dd className="font-mono">{node.resource}</dd>
          <dt className="text-neutral-dark">Namespace</dt>
          <dd className="font-mono">{node.namespace || '(cluster)'}</dd>
        </dl>
        {(node.containers ?? []).length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-semibold tracking-wide text-neutral-dark uppercase">
              Containers
            </p>
            <ul className="flex flex-col gap-1.5">
              {(node.containers ?? []).map((container, index) => (
                <li
                  key={`${container.name}-${index}`}
                  className="rounded-control border border-border bg-neutral-light/50 p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{container.name}</span>
                    <Badge variant={container.ready ? 'success' : 'warning'}>
                      {container.ready ? 'Ready' : 'Not ready'}
                    </Badge>
                  </div>
                  {container.image && (
                    <p className="mt-1 break-all font-mono text-[10px] text-neutral-dark">
                      {container.image}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {node.id !== targetId && (
          <Button asChild variant="outline" size="sm">
            <Link
              to="/k/$group/$version/$resource/n/$namespace/$name"
              params={{
                group: groupSegment(node.group || 'core'),
                version: node.version,
                resource: node.resource,
                namespace: namespaceSegment(node.namespace ?? ''),
                name: node.name,
              }}
              target="_blank"
            >
              Open {node.kind}
            </Link>
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

export interface DependencyGraphProps {
  gvr: Gvr
  namespace: string
  name: string
  kind: string
}

export default function DependencyGraph({ gvr, namespace, name, kind }: DependencyGraphProps) {
  const query = useOwnedGraph(gvr, namespace, name, { enabled: namespace !== '' })
  const graph = query.data
  const [selected, setSelected] = useState<GraphNode | null>(null)
  const layout = useMemo(() => (graph ? buildDependencyFlow(graph) : null), [graph])

  if (namespace === '') {
    return (
      <Alert variant="info">
        The dependency graph is available for namespaced resources. {kind} is cluster-scoped.
      </Alert>
    )
  }
  if (query.isPending) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 p-5" aria-busy="true">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-96 w-full" />
        </CardContent>
      </Card>
    )
  }
  if (query.isError) {
    return (
      <QueryError
        error={query.error}
        subject={`the dependency graph of ${name}`}
        onRetry={() => void query.refetch()}
      />
    )
  }
  if (!graph || !layout) {
    return <Alert variant="info">No dependency data is available yet.</Alert>
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-bold">Dependency graph</h2>
        <p className="max-w-4xl text-sm text-neutral-dark">
          How the {kind} depends on other custom resources, workloads, pods, routes, gateways,
          autoscalers, configuration and storage. Drag to pan, use the controls to zoom, and select
          a resource to inspect it.
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <div
              className="h-[34rem] w-full"
              role="region"
              aria-label={`Dependency graph of ${graph.target.kind} ${graph.target.name}`}
              style={{ background: 'var(--ks-neutral-light)' }}
            >
              <ReactFlow
                nodes={layout.nodes}
                edges={layout.edges}
                nodeTypes={nodeTypes}
                fitView
                fitViewOptions={{ padding: 0.2 }}
                minZoom={0.2}
                maxZoom={1.8}
                nodesDraggable={false}
                nodesConnectable={false}
                elementsSelectable
                proOptions={{ hideAttribution: true }}
                onNodeClick={(_, flowNode) => setSelected(flowNode.data.graphNode)}
                onPaneClick={() => setSelected(null)}
              >
                <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
                <Controls showInteractive={false} />
                <MiniMap
                  pannable
                  zoomable
                  nodeStrokeWidth={2}
                  nodeColor={(flowNode) => {
                    const data = flowNode.data as { graphNode?: GraphNode } | undefined
                    return data?.graphNode ? nodeStateColor(data.graphNode.state) : '#64748b'
                  }}
                />
              </ReactFlow>
            </div>
          </CardContent>
        </Card>
        <NodeInspector
          node={selected}
          targetId={graph.target.id}
          onClose={() => setSelected(null)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-border bg-card px-4 py-3 text-xs text-neutral-dark">
        <span className="font-semibold text-foreground">Levels:</span>
        {[
          'Target resource',
          'KServe CRDs',
          'Gateway / routing CRDs',
          'Native Kubernetes resources',
          'Pods',
        ].map((label, index) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className="flex size-4 items-center justify-center rounded-full bg-primary/10 text-[10px] font-bold text-primary">
              {index}
            </span>
            {label}
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-border bg-card px-4 py-3 text-xs text-neutral-dark">
        <span className="flex items-center gap-1.5 font-semibold text-foreground">
          <Box aria-hidden="true" className="size-3.5 text-primary" />
          States:
        </span>
        {[
          ['ready', 'Ready'],
          ['pending', 'Pending'],
          ['not-ready', 'Not ready'],
          ['failed', 'Failed'],
          ['unknown', 'Unknown'],
        ].map(([state, label]) => (
          <span key={state} className="inline-flex items-center gap-1.5">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: nodeStateColor(state) }}
            />
            {label}
          </span>
        ))}
      </div>

      <GraphFallback graph={graph} />
    </div>
  )
}
