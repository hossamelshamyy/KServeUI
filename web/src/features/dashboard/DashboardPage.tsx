// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Link } from '@tanstack/react-router'
import { Activity, ArrowUpRight } from 'lucide-react'

import {
  useAllocations,
  useCatalog,
  useClusterChecks,
  useNamespaceEvents,
  useResourceList,
} from '@/api/hooks'
import type { KubeResource } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import { CheckStatusBadge } from '@/features/resources/StatusBadge'
import { QueryError } from '@/features/common/QueryError'
import { findKserveResource } from '@/lib/catalog'
import { formatCpu, formatMemory } from '@/lib/quantities'
import { countStatuses, resourceAge, resourceName } from '@/lib/resource'
import { cn } from '@/lib/utils'
import { useNamespace } from '@/features/namespaces/NamespaceContext'

const DASHBOARD_KINDS = [
  'InferenceService',
  'LLMInferenceService',
  'InferenceGraph',
  'TrainedModel',
] as const

export function DashboardPage() {
  const { namespace } = useNamespace()
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-sm text-neutral-dark">
          Overview of KServe resources
          {namespace ? ` in namespace ${namespace}` : ' in all namespaces'}.
        </p>
      </header>

      <section aria-label="Resource counts" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {DASHBOARD_KINDS.map((kind) => (
          <KindSummaryCard key={kind} kind={kind} />
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <ClusterChecksCard />
        <ResourceAllocationsCard />
      </section>

      <RecentEventsCard />
    </div>
  )
}

function ResourceAllocationsCard() {
  const query = useAllocations()
  const allocations = query.data

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="size-4 text-primary" aria-hidden="true" />
          Resource allocations
        </CardTitle>
        <CardDescription>
          Requested resources of deployed pods against cluster capacity.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-0">
        {query.isPending && (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-3/4" />
          </div>
        )}
        {query.isError && (
          <QueryError
            error={query.error}
            subject="resource allocations"
            onRetry={() => void query.refetch()}
          />
        )}
        {query.isSuccess && allocations && (
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-neutral-dark">CPU</dt>
              <dd className="font-semibold">
                {formatCpu(allocations.allocated.cpu)} of {formatCpu(allocations.capacity.cpu)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-neutral-dark">Memory</dt>
              <dd className="font-semibold">
                {formatMemory(allocations.allocated.memory)} of{' '}
                {formatMemory(allocations.capacity.memory)}
              </dd>
            </div>
            {Object.entries(allocations.capacity.accelerators ?? {}).length === 0 ? (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-neutral-dark">Accelerators</dt>
                <dd className="text-neutral-dark">None installed</dd>
              </div>
            ) : (
              Object.entries(allocations.capacity.accelerators ?? {}).map(([name, total]) => (
                <div key={name} className="flex items-center justify-between gap-3">
                  <dt className="break-all text-neutral-dark">{name}</dt>
                  <dd className="font-semibold">
                    {allocations.allocated.accelerators?.[name] ?? 0} of {total}
                  </dd>
                </div>
              ))
            )}
          </dl>
        )}
        <Link
          to="/models"
          className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-primary hover:underline"
        >
          Deployed models
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </CardContent>
    </Card>
  )
}

function KindSummaryCard({ kind }: { kind: string }) {
  const { data: catalog } = useCatalog()
  const { namespace } = useNamespace()
  const entry = findKserveResource(catalog, kind)
  const gvr = entry
    ? { group: entry.group, version: entry.version, resource: entry.resource }
    : { group: '', version: '', resource: '' }
  const namespaced = entry?.scope !== 'Cluster'
  const query = useResourceList(gvr, {
    namespace: namespaced ? namespace : '',
    enabled: Boolean(entry),
  })

  const items = query.data?.items ?? []
  const counts = countStatuses(items)

  return (
    <Card>
      <CardHeader className="pb-1">
        <CardDescription>{kind}</CardDescription>
        <CardTitle className="flex items-baseline gap-2">
          {query.isSuccess ? (
            <span className="text-3xl">{counts.total}</span>
          ) : query.isError ? (
            <span className="text-2xl">—</span>
          ) : (
            <Skeleton className="h-9 w-16" />
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-1">
        {query.isError ? (
          <QueryError error={query.error} subject={kind} onRetry={() => void query.refetch()} />
        ) : (
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <div className="flex items-center gap-1.5">
              <dt className="text-neutral-dark">Ready</dt>
              <dd className="font-semibold text-success">{counts.ready}</dd>
            </div>
            <div className="flex items-center gap-1.5">
              <dt className="text-neutral-dark">Not ready</dt>
              <dd className="font-semibold text-danger">{counts.notReady}</dd>
            </div>
            <div className="flex items-center gap-1.5">
              <dt className="text-neutral-dark">Unknown</dt>
              <dd className="font-semibold text-neutral-dark">{counts.unknown}</dd>
            </div>
          </dl>
        )}
        {entry && (
          <Link
            to="/k/$group/$version/$resource"
            params={{ group: entry.group, version: entry.version, resource: entry.resource }}
            className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-primary hover:underline"
          >
            Open {kind}s
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </CardContent>
    </Card>
  )
}

function ClusterChecksCard() {
  const query = useClusterChecks()
  const checks = query.data?.checks ?? []
  const problems = checks.filter((check) => check.status !== 'ok')
  const okCount = checks.filter((check) => check.status === 'ok').length
  const errorCount = checks.filter((check) => check.status === 'error').length
  const warningCount = checks.filter((check) => check.status === 'warning').length

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="size-4 text-primary" aria-hidden="true" />
          Cluster checks
        </CardTitle>
        <CardDescription>
          {query.isSuccess
            ? `${okCount} ok · ${warningCount} warnings · ${errorCount} errors`
            : 'State of KServe and its dependencies in this cluster.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-0">
        {query.isPending && (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-4/5" />
          </div>
        )}
        {query.isError && (
          <QueryError
            error={query.error}
            subject="cluster checks"
            onRetry={() => void query.refetch()}
          />
        )}
        {query.isSuccess && problems.length === 0 && (
          <p className="text-sm text-neutral-dark">Everything looks good.</p>
        )}
        {query.isSuccess && problems.length > 0 && (
          <ul className="flex flex-col gap-2">
            {problems.slice(0, 4).map((check) => (
              <li key={check.id} className="flex items-start gap-2 text-sm">
                <CheckStatusBadge status={check.status} />
                <span className="min-w-0 text-neutral-dark">
                  <span className="font-semibold text-foreground">{check.title}:</span>{' '}
                  {check.message}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Link to="/settings" className="w-fit text-sm font-semibold text-primary hover:underline">
          All checks and versions
        </Link>
      </CardContent>
    </Card>
  )
}

function eventTime(object: KubeResource): number {
  const status = object as KubeResource & {
    lastTimestamp?: string
    eventTime?: string
    metadata?: { creationTimestamp?: string }
  }
  const timestamp =
    status.lastTimestamp ?? status.eventTime ?? status.metadata?.creationTimestamp ?? ''
  return Date.parse(timestamp) || 0
}

function RecentEventsCard() {
  const { namespace } = useNamespace()
  const query = useNamespaceEvents(namespace)
  const items = [...(query.data?.items ?? [])]
    .sort((a, b) => eventTime(b) - eventTime(a))
    .slice(0, 6)

  if (!namespace) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Recent events</CardTitle>
          <CardDescription>Latest Kubernetes events in a namespace.</CardDescription>
        </CardHeader>
        <CardContent>
          <Alert variant="info">Choose a namespace in the header to see its recent events.</Alert>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent events</CardTitle>
        <CardDescription>Latest events in namespace {namespace}.</CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {query.isPending && (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-3/4" />
          </div>
        )}
        {query.isError && (
          <QueryError error={query.error} subject="events" onRetry={() => void query.refetch()} />
        )}
        {query.isSuccess && items.length === 0 && (
          <p className="text-sm text-neutral-dark">No events in this namespace yet.</p>
        )}
        {query.isSuccess && items.length > 0 && (
          <ul className="flex flex-col gap-2.5">
            {items.map((event, index) => (
              <EventRow key={`${resourceName(event)}-${index}`} event={event} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function EventRow({ event }: { event: KubeResource }) {
  const type = typeof event.type === 'string' ? event.type : 'Normal'
  const reason = typeof event.reason === 'string' ? event.reason : ''
  const message = typeof event.message === 'string' ? event.message : ''
  const involved = event.involvedObject as { kind?: string; name?: string } | undefined
  return (
    <li className="flex items-start gap-2 text-sm">
      <span
        className={cn(
          'mt-0.5 rounded-badge border px-1.5 py-0.5 text-xs font-semibold uppercase',
          type === 'Warning'
            ? 'border-danger/30 bg-danger/10 text-danger'
            : 'border-border bg-neutral-light text-neutral-dark',
        )}
      >
        {type}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate">
          <span className="font-semibold">{reason}</span>
          {involved?.kind && involved?.name ? (
            <span className="text-neutral-dark">
              {' '}
              on {involved.kind}/{involved.name}
            </span>
          ) : null}
        </p>
        <p className="line-clamp-2 text-neutral-dark">{message}</p>
      </div>
      <span className="shrink-0 text-xs text-neutral-dark">{resourceAge(event)}</span>
    </li>
  )
}
