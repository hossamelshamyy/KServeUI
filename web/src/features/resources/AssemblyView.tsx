// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Edges, Html, Line, OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Box, RotateCcw } from 'lucide-react'
import { Component, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as THREE from 'three'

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
import { Link } from '@tanstack/react-router'

import { QueryError } from '@/features/common/QueryError'
import {
  defaultVisibleLayers,
  edgeColor,
  graphLayers,
  layerColor,
  layerDescription,
  layerLabel,
  layoutAssembly,
  nodeStateColor,
  nodeStateLabel,
  type PositionedNode,
} from '@/lib/assembly'

const LAYER_HELP = 'Each ring is one layer of the assembly. Click a part to inspect it.'

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    return Boolean(context)
  } catch {
    return false
  }
}

class CanvasErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }
  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function canvasFallback(graph: OwnedGraph): ReactNode {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-slate-200">
      <Box aria-hidden="true" className="size-10 text-sky-400" />
      <p className="max-w-md text-sm">
        3D rendering is not available in this browser (WebGL is required). The accessible 2D
        assembly below lists every {graph.target.kind} layer, part and relationship.
      </p>
    </div>
  )
}

function LayerPlate({ layer }: { layer: ReturnType<typeof layoutAssembly>['layers'][number] }) {
  const radius = Math.max(layer.radius + 0.9, 1.8)
  const color = layerColor(layer.id)
  return (
    <group position={[0, layer.y - 0.38, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[Math.max(radius - 0.8, 0.6), radius, 96]} />
        <meshBasicMaterial color={color} transparent opacity={0.1} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[radius - 0.015, radius + 0.015, 96]} />
        <meshBasicMaterial color={color} transparent opacity={0.45} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[Math.max(radius - 0.83, 0.5), Math.max(radius - 0.8, 0.6), 96]} />
        <meshBasicMaterial color={color} transparent opacity={0.2} side={THREE.DoubleSide} />
      </mesh>
      <Html
        position={[radius + 0.35, 0, 0]}
        center
        distanceFactor={12}
        style={{ pointerEvents: 'none' }}
      >
        <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/80 px-2.5 py-1 text-[10px] font-semibold whitespace-nowrap text-slate-100 shadow-lg backdrop-blur">
          <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
          {layer.label}
          <span className="text-slate-400">· {layer.count}</span>
        </div>
      </Html>
    </group>
  )
}

function NodeLabel({ node, selected }: { node: GraphNode; selected: boolean }) {
  const color = nodeStateColor(node.state)
  return (
    <Html position={[0, 0.78, 0]} center distanceFactor={11} style={{ pointerEvents: 'none' }}>
      <div
        className={`flex max-w-44 items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-medium whitespace-nowrap shadow ${
          selected
            ? 'border-amber-300 bg-slate-900 text-white'
            : 'border-white/15 bg-slate-950/75 text-slate-100'
        }`}
      >
        <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <span className="truncate">{node.name}</span>
      </div>
    </Html>
  )
}

function ResourceNode({
  node,
  selected,
  onSelect,
}: {
  node: PositionedNode
  selected: boolean
  onSelect: (node: PositionedNode) => void
}) {
  const isTarget = node.layer === 'target'
  const color = isTarget ? layerColor('target') : nodeStateColor(node.state)
  const scale: [number, number, number] = isTarget ? [1.8, 0.95, 1.35] : [1.25, 0.62, 0.9]
  return (
    <group position={node.position}>
      <mesh
        scale={selected ? 1.12 : 1}
        onClick={(event) => {
          event.stopPropagation()
          onSelect(node)
        }}
        onPointerOver={(event) => {
          event.stopPropagation()
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          document.body.style.cursor = ''
        }}
      >
        <boxGeometry args={scale} />
        <meshStandardMaterial
          color={color}
          transparent
          opacity={selected ? 0.98 : 0.86}
          emissive={color}
          emissiveIntensity={selected ? 0.55 : 0.16}
          roughness={0.32}
          metalness={0.28}
        />
        <Edges color={selected ? '#ffffff' : '#e2e8f0'} threshold={15} />
      </mesh>
      {isTarget && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.56, 0]}>
          <ringGeometry args={[1.25, 1.55, 64]} />
          <meshBasicMaterial color="#fbbf24" transparent opacity={0.55} side={THREE.DoubleSide} />
        </mesh>
      )}
      <NodeLabel node={node} selected={selected} />
    </group>
  )
}

function PodNode({
  node,
  selected,
  onSelect,
}: {
  node: PositionedNode
  selected: boolean
  onSelect: (node: PositionedNode) => void
}) {
  const containers = node.containers ?? []
  const shellColor = nodeStateColor(node.state)
  return (
    <group position={node.position}>
      <mesh
        onClick={(event) => {
          event.stopPropagation()
          onSelect(node)
        }}
        onPointerOver={(event) => {
          event.stopPropagation()
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          document.body.style.cursor = ''
        }}
      >
        <boxGeometry args={[1.4, 0.95, 1.05]} />
        <meshStandardMaterial
          color={shellColor}
          transparent
          opacity={selected ? 0.24 : 0.12}
          emissive={shellColor}
          emissiveIntensity={selected ? 0.35 : 0.08}
          roughness={0.5}
        />
        <Edges color={selected ? '#ffffff' : shellColor} threshold={15} />
      </mesh>
      {containers.length === 0 ? (
        <mesh>
          <sphereGeometry args={[0.18, 20, 14]} />
          <meshStandardMaterial color={shellColor} emissive={shellColor} emissiveIntensity={0.35} />
        </mesh>
      ) : (
        containers.map((container, index) => {
          const offset = (index - (containers.length - 1) / 2) * 0.38
          const color = container.ready ? '#22c55e' : '#f97316'
          return (
            <mesh key={`${container.name}-${index}`} position={[offset, 0, 0]}>
              <sphereGeometry args={[0.17, 20, 14]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={0.35}
                roughness={0.25}
              />
            </mesh>
          )
        })
      )}
      <NodeLabel node={node} selected={selected} />
    </group>
  )
}

function AssemblyScene({
  layout,
  selectedId,
  onSelect,
}: {
  layout: ReturnType<typeof layoutAssembly>
  selectedId: string | undefined
  onSelect: (node: PositionedNode) => void
}) {
  return (
    <>
      <ambientLight intensity={0.85} />
      <hemisphereLight args={['#93c5fd', '#0f172a', 0.55]} />
      <directionalLight position={[9, 14, 8]} intensity={2.1} />
      <pointLight position={[-8, 8, -7]} intensity={35} color="#38bdf8" />
      {layout.layers
        .filter((layer) => layer.id !== 'target')
        .map((layer) => (
          <LayerPlate key={layer.id} layer={layer} />
        ))}
      {layout.edges.map((edge, index) => (
        <Line
          key={`${edge.from}-${edge.to}-${edge.type}-${index}`}
          points={[edge.fromPosition, edge.toPosition]}
          color={edgeColor(edge.type)}
          lineWidth={1.1}
          transparent
          opacity={0.42}
          dashed={edge.type !== 'owner'}
          dashSize={0.18}
          gapSize={0.12}
        />
      ))}
      {layout.nodes.map((node) =>
        node.layer === 'pod' ? (
          <PodNode
            key={node.id}
            node={node}
            selected={selectedId === node.id}
            onSelect={onSelect}
          />
        ) : (
          <ResourceNode
            key={node.id}
            node={node}
            selected={selectedId === node.id}
            onSelect={onSelect}
          />
        ),
      )}
    </>
  )
}

function LayerToggles({
  graph,
  visible,
  onChange,
}: {
  graph: OwnedGraph
  visible: Set<string>
  onChange: (next: Set<string>) => void
}) {
  const layers = graphLayers(graph)
  const counts = new Map<string, number>()
  for (const node of graph.nodes) {
    const layer = node.layer || 'other'
    counts.set(layer, (counts.get(layer) ?? 0) + 1)
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold tracking-wide text-neutral-dark uppercase">Layers</p>
        <button
          type="button"
          className="text-xs font-semibold text-primary hover:underline"
          onClick={() => onChange(defaultVisibleLayers(graph))}
        >
          Show all
        </button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {layers.map((layer) => {
          const count = layer === 'target' ? 1 : (counts.get(layer) ?? 0)
          const disabled = layer === 'target'
          return (
            <label
              key={layer}
              className="flex cursor-pointer items-center gap-1.5 text-sm"
              title={layerDescription(layer)}
            >
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={disabled || visible.has(layer)}
                disabled={disabled}
                onChange={(event) => {
                  const next = new Set(visible)
                  if (event.target.checked) {
                    next.add(layer)
                  } else {
                    next.delete(layer)
                  }
                  onChange(next)
                }}
              />
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: layerColor(layer) }}
                aria-hidden="true"
              />
              <span>{layerLabel(layer)}</span>
              <span className="text-xs text-neutral-dark">{count}</span>
            </label>
          )
        })}
      </div>
    </div>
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
            <Box aria-hidden="true" className="size-4 text-primary" />
            Inspector
          </CardTitle>
          <CardDescription>
            Select a part in the 3D assembly or the 2D table to see its state, detail and
            containers.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }
  const stateColor = nodeStateColor(node.state)
  const layer = node.layer || 'other'
  return (
    <Card className="h-fit">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardDescription>{layerLabel(layer)}</CardDescription>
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
          <Badge variant="outline" className="capitalize">
            <span
              className="mr-1 inline-block size-1.5 rounded-full"
              style={{ backgroundColor: stateColor }}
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
                  {(container.restartCount ?? 0) > 0 && (
                    <p className="mt-1 text-xs text-warning">
                      {container.restartCount} restart{container.restartCount === 1 ? '' : 's'}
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

function TwoDimensionalAssembly({
  graph,
  onSelect,
}: {
  graph: OwnedGraph
  onSelect: (node: GraphNode) => void
}) {
  const names = new Map<string, string>()
  names.set(graph.target.id, `${graph.target.kind}/${graph.target.name}`)
  for (const node of graph.nodes) {
    names.set(node.id, `${node.kind}/${node.name}`)
  }
  const nodes = [graph.target, ...graph.nodes]
  return (
    <details className="rounded-card border border-border bg-card p-4">
      <summary className="cursor-pointer text-sm font-bold">
        Accessible 2D assembly ({nodes.length} parts, {graph.edges.length} relationships)
      </summary>
      <div className="mt-4 flex flex-col gap-5">
        <div className="overflow-x-auto">
          <Table aria-label="Assembly parts">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Layer</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Namespace</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Detail</TableHead>
                <TableHead>Containers</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {nodes.map((node) => (
                <TableRow key={node.id}>
                  <TableCell className="text-neutral-dark">
                    {layerLabel(node.layer || 'other')}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{node.kind}</Badge>
                  </TableCell>
                  <TableCell className="break-all">
                    <button
                      type="button"
                      className="text-left font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                      onClick={() => onSelect(node)}
                    >
                      {node.name}
                    </button>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-neutral-dark">
                    {node.namespace || '—'}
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
            <p className="mt-1 text-sm text-neutral-dark">No relationships were found yet.</p>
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

export interface AssemblyViewProps {
  gvr: Gvr
  namespace: string
  name: string
  kind: string
}

export default function AssemblyView({ gvr, namespace, name, kind }: AssemblyViewProps) {
  const query = useOwnedGraph(gvr, namespace, name, { enabled: namespace !== '' })
  const graph = query.data
  const graphKey = graph ? `${graph.target.id}:${graph.nodes.length}:${graph.edges.length}` : ''
  const [visible, setVisible] = useState<Set<string>>(new Set())
  const [explode, setExplode] = useState(1)
  const [autoRotate, setAutoRotate] = useState(false)
  const [selected, setSelected] = useState<GraphNode | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [webgl, setWebgl] = useState<boolean | null>(null)

  useEffect(() => {
    setWebgl(supportsWebGL())
  }, [])

  useEffect(() => {
    if (!graph) {
      return
    }
    setVisible(defaultVisibleLayers(graph))
    setSelected((current) =>
      current &&
      (current.id === graph.target.id || graph.nodes.some((node) => node.id === current.id))
        ? current
        : null,
    )
    // Reset layer visibility when a different graph arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphKey])

  const layout = useMemo(
    () => (graph ? layoutAssembly(graph, { visibleLayers: visible, explode }) : null),
    [explode, graph, visible],
  )

  if (namespace === '') {
    return (
      <Alert variant="info">
        The assembly view is available for namespaced resources. {kind} is cluster-scoped.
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
        subject={`the assembly of ${name}`}
        onRetry={() => void query.refetch()}
      />
    )
  }
  if (!graph || !layout) {
    return <Alert variant="info">No assembly data is available yet.</Alert>
  }

  const fallback = canvasFallback(graph)
  const fullLayout = layoutAssembly(graph, { explode: 1 })

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-bold">Exploded assembly</h2>
        <p className="max-w-3xl text-sm text-neutral-dark">
          The {kind} is at the base. Each ring above it is a layer of resources it owns or
          references: workloads, pods with their containers, routing, services, gateways,
          autoscaling, configuration and storage. Rotate and zoom to inspect the stack, or use the
          controls to change the explosion.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <LayerToggles graph={graph} visible={visible} onChange={setVisible} />
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="assembly-explode"
                  className="text-xs font-semibold text-neutral-dark"
                >
                  Explosion <span className="font-normal">{explode.toFixed(1)}×</span>
                </label>
                <input
                  id="assembly-explode"
                  type="range"
                  min={0.3}
                  max={2}
                  step={0.1}
                  value={explode}
                  onChange={(event) => setExplode(Number(event.target.value))}
                  className="w-36 accent-primary"
                />
              </div>
              <Button
                type="button"
                variant={autoRotate ? 'default' : 'outline'}
                size="sm"
                aria-pressed={autoRotate}
                onClick={() => setAutoRotate((value) => !value)}
              >
                {autoRotate ? 'Stop rotation' : 'Auto-rotate'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setResetKey((value) => value + 1)
                  setSelected(null)
                }}
              >
                <RotateCcw aria-hidden="true" />
                Reset view
              </Button>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div
              className="relative h-[32rem] overflow-hidden rounded-card border border-slate-800 bg-slate-950"
              aria-label={`3D exploded assembly of ${graph.target.kind} ${graph.target.name}`}
              role="img"
            >
              {webgl === false ? (
                fallback
              ) : webgl === true ? (
                <CanvasErrorBoundary fallback={fallback}>
                  <Canvas
                    key={resetKey}
                    camera={{ position: [7.5, 8.5, 12], fov: 44 }}
                    dpr={[1, 2]}
                    gl={{ antialias: true }}
                    onPointerMissed={() => setSelected(null)}
                  >
                    <color attach="background" args={['#0b1220']} />
                    <fog attach="fog" args={['#0b1220', 20, 42]} />
                    <AssemblyScene
                      layout={layout}
                      selectedId={selected?.id}
                      onSelect={(node) => setSelected(node)}
                    />
                    <OrbitControls
                      makeDefault
                      enableDamping
                      autoRotate={autoRotate}
                      autoRotateSpeed={0.7}
                      minDistance={5}
                      maxDistance={34}
                    />
                  </Canvas>
                </CanvasErrorBoundary>
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-slate-300">
                  Preparing 3D view…
                </div>
              )}
              <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[90%] flex-wrap gap-x-3 gap-y-1 rounded-control border border-white/10 bg-slate-950/75 px-3 py-2 text-[11px] text-slate-200 backdrop-blur">
                <span className="font-semibold">State:</span>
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
                <span className="text-slate-400">· {LAYER_HELP}</span>
              </div>
            </div>
            <NodeInspector
              node={selected}
              targetId={graph.target.id}
              onClose={() => setSelected(null)}
            />
          </div>

          <div className="grid gap-2 text-xs text-neutral-dark sm:grid-cols-2 xl:grid-cols-4">
            {fullLayout.layers.map((layer) => (
              <div key={layer.id} className="rounded-control border border-border p-2.5">
                <p className="flex items-center gap-1.5 font-semibold text-foreground">
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: layerColor(layer.id) }}
                  />
                  {layer.label}{' '}
                  <span className="font-normal text-neutral-dark">({layer.count})</span>
                </p>
                <p className="mt-0.5">{layer.description}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <TwoDimensionalAssembly graph={graph} onSelect={(node) => setSelected(node)} />
    </div>
  )
}
