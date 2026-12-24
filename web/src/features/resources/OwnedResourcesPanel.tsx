// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { FileText } from 'lucide-react'
import { useState } from 'react'

import { useOwned } from '@/api/hooks'
import type { Gvr, KubeResource } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent } from '@/design-system/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system/ui/table'
import { QueryError } from '@/features/common/QueryError'
import { resourceAge, resourceName } from '@/lib/resource'
import { LogsDialog } from './LogsDialog'

interface OwnedResourcesPanelProps {
  gvr: Gvr
  namespace: string
  name: string
}

interface OwnedRow {
  kind: string
  name: string
  object: KubeResource
  resource: string
}

function asResource(value: unknown): KubeResource {
  return typeof value === 'object' && value !== null ? (value as KubeResource) : {}
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function workloadSummary(kind: string, object: KubeResource): string {
  const status = asResource(object.status)
  const spec = asResource(object.spec)
  switch (kind) {
    case 'Deployment':
    case 'LeaderWorkerSet':
    case 'StatefulSet': {
      const desired = numberOrUndefined(status.replicas) ?? numberOrUndefined(spec.replicas)
      const ready = numberOrUndefined(status.readyReplicas) ?? 0
      return desired !== undefined ? `${ready}/${desired} ready` : `${ready} ready`
    }
    case 'HorizontalPodAutoscaler': {
      const current = numberOrUndefined(status.currentReplicas)
      const desired = numberOrUndefined(status.desiredReplicas)
      return current !== undefined || desired !== undefined
        ? `${current ?? '?'}/${desired ?? '?'} replicas`
        : ''
    }
    case 'ScaledObject': {
      const max = numberOrUndefined(spec.maxReplicaCount)
      return max !== undefined ? `max ${max} replicas` : ''
    }
    case 'Service': {
      const type = typeof spec.type === 'string' ? spec.type : 'ClusterIP'
      const clusterIP = typeof spec.clusterIP === 'string' ? spec.clusterIP : ''
      return clusterIP ? `${type} · ${clusterIP}` : type
    }
    default:
      return ''
  }
}

interface PodState {
  phase: string
  ready: number
  total: number
  restarts: number
}

function podState(object: KubeResource): PodState {
  const status = asResource(object.status)
  const spec = asResource(object.spec)
  const containerStatuses = Array.isArray(status.containerStatuses)
    ? (status.containerStatuses as { ready?: unknown; restartCount?: unknown }[])
    : []
  const specContainers = Array.isArray(spec.containers) ? spec.containers : []
  const total = Math.max(containerStatuses.length, specContainers.length)
  const ready = containerStatuses.filter((container) => container.ready === true).length
  const restarts = containerStatuses.reduce(
    (sum, container) => sum + (numberOrUndefined(container.restartCount) ?? 0),
    0,
  )
  return {
    phase: typeof status.phase === 'string' ? status.phase : 'Unknown',
    ready,
    total,
    restarts,
  }
}

const phaseVariant: Record<string, 'success' | 'warning' | 'danger' | 'secondary'> = {
  Running: 'success',
  Succeeded: 'secondary',
  Pending: 'warning',
  Failed: 'danger',
}

/** Workloads KServe created for a service, plus their pods with a log viewer. */
export function OwnedResourcesPanel({ gvr, namespace, name }: OwnedResourcesPanelProps) {
  const query = useOwned(gvr, namespace, name, { enabled: namespace !== '' })
  const [logsPod, setLogsPod] = useState<KubeResource | null>(null)

  if (namespace === '') {
    return <Alert variant="info">Workloads are only listed for namespaced resources.</Alert>
  }
  if (query.isPending) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 p-5" aria-busy="true">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-6 w-full" />
          ))}
        </CardContent>
      </Card>
    )
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} subject="workloads" onRetry={() => void query.refetch()} />
    )
  }

  const rows: OwnedRow[] = query.data.items.map((item) => ({
    kind: item.kind,
    name: item.name,
    resource: item.resource,
    object: asResource(item.object),
  }))
  const pods = rows.filter((row) => row.resource === 'pods')
  const workloads = rows.filter((row) => row.resource !== 'pods')

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Workloads</h2>
        {workloads.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-center text-sm text-neutral-dark">
              No workloads were found for this object yet.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table aria-label="Workloads">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Kind</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>State</TableHead>
                    <TableHead>Age</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {workloads.map((row) => (
                    <TableRow key={`${row.kind}/${row.name}`}>
                      <TableCell>
                        <Badge variant="secondary">{row.kind}</Badge>
                      </TableCell>
                      <TableCell className="font-semibold break-all">{row.name}</TableCell>
                      <TableCell className="text-neutral-dark">
                        {workloadSummary(row.kind, row.object) || '—'}
                      </TableCell>
                      <TableCell className="text-neutral-dark">{resourceAge(row.object)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">Pods</h2>
        {pods.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-center text-sm text-neutral-dark">
              No pods were found for this object yet.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table aria-label="Pods">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Name</TableHead>
                    <TableHead>Phase</TableHead>
                    <TableHead>Ready</TableHead>
                    <TableHead>Restarts</TableHead>
                    <TableHead>Node</TableHead>
                    <TableHead>Age</TableHead>
                    <TableHead className="text-right">Logs</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pods.map((row) => {
                    const state = podState(row.object)
                    const node = asResource(row.object.spec).nodeName
                    return (
                      <TableRow key={row.name}>
                        <TableCell className="font-semibold break-all">{row.name}</TableCell>
                        <TableCell>
                          <Badge variant={phaseVariant[state.phase] ?? 'secondary'}>
                            {state.phase}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-neutral-dark">
                          {state.ready}/{state.total}
                        </TableCell>
                        <TableCell className="text-neutral-dark">{state.restarts}</TableCell>
                        <TableCell className="text-neutral-dark">
                          {typeof node === 'string' ? node : '—'}
                        </TableCell>
                        <TableCell className="text-neutral-dark">
                          {resourceAge(row.object)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setLogsPod(row.object)}
                            aria-label={`View logs of ${resourceName(row.object) || row.name}`}
                          >
                            <FileText aria-hidden="true" />
                            Logs
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </section>

      <LogsDialog
        namespace={namespace}
        pod={logsPod ?? {}}
        open={logsPod !== null}
        onOpenChange={(open) => {
          if (!open) {
            setLogsPod(null)
          }
        }}
      />
    </div>
  )
}
