// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Link } from '@tanstack/react-router'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  Cpu,
  Database,
  Gauge,
  Info,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import {
  useAllocations,
  useClusterChecks,
  useDashboardOverview,
  useNamespaceEvents,
  usePrometheusRange,
  useUiConfig,
} from '@/api/hooks'
import type { DashboardInsight, KubeResource, PrometheusResponse } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import {
  DonutChart,
  HorizontalBarList,
  type BarDatum,
  type ChartDatum,
} from '@/design-system/Charts'
import { QueryError } from '@/features/common/QueryError'
import { useNamespace } from '@/features/namespaces/NamespaceContext'
import { CheckStatusBadge } from '@/features/resources/StatusBadge'
import { resourceAge, resourceName } from '@/lib/resource'
import { formatCpu, formatMemory } from '@/lib/quantities'

const MODEL_KINDS = ['InferenceService', 'LLMInferenceService', 'InferenceGraph', 'TrainedModel']
const PHASE_COLORS: Record<string, string> = {
  Running: '#16a34a',
  Pending: '#f59e0b',
  Succeeded: '#2563eb',
  Failed: '#dc2626',
  Unknown: '#64748b',
}

function modelTotals(overview: ReturnType<typeof useDashboardOverview>['data']) {
  const totals = { total: 0, ready: 0, notReady: 0, unknown: 0 }
  for (const item of overview?.resourceHealth ?? []) {
    if (!MODEL_KINDS.includes(item.kind)) {
      continue
    }
    totals.total += item.total
    totals.ready += item.ready
    totals.notReady += item.notReady
    totals.unknown += item.unknown
  }
  return totals
}

export function DashboardPage() {
  const { namespace } = useNamespace()
  const overviewQuery = useDashboardOverview(namespace)
  const overview = overviewQuery.data

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-sm text-neutral-dark">
          Health, capacity and insights for KServe resources
          {namespace ? ` in namespace ${namespace}` : ' across all namespaces'}.
        </p>
      </header>

      {overviewQuery.isPending && (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading dashboard">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Card key={index}>
                <CardHeader className="pb-1">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-9 w-16" />
                </CardHeader>
                <CardContent className="pt-0">
                  <Skeleton className="h-4 w-32" />
                </CardContent>
              </Card>
            ))}
          </div>
          <Skeleton className="h-24 w-full" />
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        </div>
      )}

      {overviewQuery.isError && (
        <QueryError
          error={overviewQuery.error}
          subject="the dashboard overview"
          onRetry={() => void overviewQuery.refetch()}
        />
      )}

      {overview && (
        <>
          <InsightsSection insights={overview.insights} />
          <KpiSection overview={overview} />
          <ChartsSection overview={overview} />
          <section className="grid gap-4 lg:grid-cols-2">
            <ClusterChecksCard />
            <RecentEventsCard />
          </section>
        </>
      )}
    </div>
  )
}

function InsightsSection({ insights }: { insights: DashboardInsight[] }) {
  if (insights.length === 0) {
    return null
  }
  return (
    <section aria-label="Insights" className="flex flex-col gap-3">
      <h2 className="text-lg font-bold">Insights</h2>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {insights.slice(0, 6).map((insight) => {
          const variant =
            insight.severity === 'warning'
              ? 'warning'
              : insight.severity === 'success'
                ? 'success'
                : 'info'
          const Icon =
            variant === 'warning' ? AlertTriangle : variant === 'success' ? CheckCircle2 : Info
          return (
            <Alert key={insight.id} variant={variant} className="h-full">
              <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="font-semibold">{insight.title}</p>
                <p className="text-sm text-neutral-dark">{insight.detail}</p>
              </div>
            </Alert>
          )
        })}
      </div>
    </section>
  )
}

function KpiSection({
  overview,
}: {
  overview: NonNullable<ReturnType<typeof useDashboardOverview>['data']>
}) {
  const models = modelTotals(overview)
  const cache = overview.cache
  return (
    <section aria-label="Dashboard summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Card>
        <CardHeader className="pb-1">
          <CardDescription className="flex items-center gap-1.5">
            <Boxes aria-hidden="true" className="size-4 text-primary" />
            Model services
          </CardDescription>
          <CardTitle className="text-3xl">{models.total}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-x-3 gap-y-1 pt-0 text-sm">
          <span className="font-semibold text-success">{models.ready} ready</span>
          <span className="font-semibold text-danger">{models.notReady} not ready</span>
          {models.unknown > 0 && (
            <span className="font-semibold text-neutral-dark">{models.unknown} unknown</span>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-1">
          <CardDescription className="flex items-center gap-1.5">
            <Activity aria-hidden="true" className="size-4 text-primary" />
            Pods
          </CardDescription>
          <CardTitle className="text-3xl">
            {overview.workloads.ready}
            <span className="text-lg font-semibold text-neutral-dark">
              {' '}
              / {overview.workloads.total}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0 text-sm text-neutral-dark">
          {overview.workloads.unready} not ready · {overview.workloads.restarts} container restarts
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-1">
          <CardDescription className="flex items-center gap-1.5">
            <Gauge aria-hidden="true" className="size-4 text-primary" />
            Recent events
          </CardDescription>
          <CardTitle className="text-3xl">{overview.events.total}</CardTitle>
        </CardHeader>
        <CardContent className="pt-0 text-sm text-neutral-dark">
          {overview.events.warnings > 0 ? (
            <span className="font-semibold text-danger">{overview.events.warnings} warnings</span>
          ) : (
            <span className="font-semibold text-success">No warnings</span>
          )}
          <span> in this scope</span>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-1">
          <CardDescription className="flex items-center gap-1.5">
            <Database aria-hidden="true" className="size-4 text-primary" />
            Local model cache
          </CardDescription>
          <CardTitle className="text-3xl">
            {cache.installed ? `${cache.readyCaches} / ${cache.caches}` : 'Not installed'}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0 text-sm text-neutral-dark">
          {cache.installed ? (
            <>
              <span>{cache.namespaceCaches} namespace caches</span>
              <span>
                {cache.nodesWithModels} / {cache.nodes} nodes with models
              </span>
            </>
          ) : (
            <span>Install the LocalModel addon to cache models on nodes.</span>
          )}
          <Link
            to="/models/cache"
            className="inline-flex w-fit items-center gap-1 font-semibold text-primary hover:underline"
          >
            Model cache
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        </CardContent>
      </Card>
    </section>
  )
}

function stateData(
  overview: NonNullable<ReturnType<typeof useDashboardOverview>['data']>,
): ChartDatum[] {
  let ready = 0
  let notReady = 0
  let unknown = 0
  for (const item of overview.resourceHealth) {
    if (!MODEL_KINDS.includes(item.kind)) {
      continue
    }
    ready += item.ready
    notReady += item.notReady
    unknown += item.unknown
  }
  return [
    { name: 'Ready', value: ready, color: '#16a34a' },
    { name: 'Not ready', value: notReady, color: '#dc2626' },
    { name: 'Unknown', value: unknown, color: '#64748b' },
  ]
}

function ChartsSection({
  overview,
}: {
  overview: NonNullable<ReturnType<typeof useDashboardOverview>['data']>
}) {
  const allocationsQuery = useAllocations()
  const allocations = allocationsQuery.data
  const namespaceData: ChartDatum[] = (() => {
    if (!allocations) {
      return []
    }
    const sorted = [...allocations.namespaces].sort((a, b) => b.allocated.cpu - a.allocated.cpu)
    const top: ChartDatum[] = sorted.slice(0, 6).map((item) => ({
      name: item.namespace || '(cluster)',
      value: item.allocated.cpu,
      detail: `${formatMemory(item.allocated.memory)} memory`,
    }))
    const rest = sorted.slice(6).reduce((sum, item) => sum + item.allocated.cpu, 0)
    if (rest > 0) {
      top.push({ name: 'Other namespaces', value: rest })
    }
    return top
  })()

  const utilization: BarDatum[] = allocations
    ? [
        {
          name: 'CPU',
          value: allocations.allocated.cpu,
          max: allocations.capacity.cpu,
          color: '#2563eb',
          detail: `${formatCpu(allocations.allocated.cpu)} of ${formatCpu(allocations.capacity.cpu)}`,
        },
        {
          name: 'Memory',
          value: allocations.allocated.memory,
          max: allocations.capacity.memory,
          color: '#8b5cf6',
          detail: `${formatMemory(allocations.allocated.memory)} of ${formatMemory(allocations.capacity.memory)}`,
        },
        ...Object.entries(allocations.capacity.accelerators ?? {}).map(([name, total], index) => {
          const used = allocations.allocated.accelerators?.[name] ?? 0
          return {
            name,
            value: used,
            max: total,
            color: ['#f59e0b', '#16a34a', '#ec4899', '#0891b2'][index % 4],
            detail: `${used} of ${total} allocated`,
          }
        }),
      ]
    : []

  const phaseData: ChartDatum[] = overview.workloads.phases.map((phase) => ({
    name: phase.name,
    value: phase.count,
    color: PHASE_COLORS[phase.name] ?? '#64748b',
  }))
  const eventTypeData: ChartDatum[] = overview.events.types.map((item) => ({
    name: item.name,
    value: item.count,
    color: item.name === 'Warning' ? '#dc2626' : '#2563eb',
  }))
  const eventReasonData: BarDatum[] = overview.events.reasons.map((item, index) => ({
    name: item.name,
    value: item.count,
    color: ['#f59e0b', '#dc2626', '#8b5cf6', '#0891b2', '#2563eb', '#64748b'][index % 6],
  }))
  const quotaData: BarDatum[] = overview.quotas.slice(0, 6).map((quota) => ({
    name: `${quota.namespace}/${quota.name} · ${quota.resource}`,
    value: quota.percent,
    max: 100,
    detail: `${quota.used} of ${quota.hard} (${quota.percent.toFixed(1)}%)`,
    color: quota.percent >= 90 ? '#dc2626' : quota.percent >= 70 ? '#f59e0b' : '#16a34a',
  }))

  return (
    <section aria-label="Dashboard charts" className="flex min-w-0 flex-col gap-4">
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardContent className="grid min-w-0 gap-6 p-5 md:grid-cols-2">
            <DonutChart
              title="Model service health"
              description="Ready state of InferenceServices, LLMInferenceServices, InferenceGraphs and TrainedModels."
              data={stateData(overview)}
              emptyMessage="No model services found in this scope."
            />
            <DonutChart
              title="Pod phases"
              description="Phases of pods in this scope."
              data={phaseData}
              emptyMessage="No pods found in this scope."
            />
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardContent className="grid min-w-0 gap-6 p-5 md:grid-cols-2">
            <DonutChart
              title="Event types"
              description="Normal and Warning events in this scope."
              data={eventTypeData}
              emptyMessage="No Kubernetes events found in this scope."
            />
            <HorizontalBarList
              title="Most frequent event reasons"
              description="Top event reasons, which often point to the root cause."
              data={eventReasonData}
              emptyMessage="No event reasons reported."
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cpu aria-hidden="true" className="size-4 text-primary" />
              Resource allocations
            </CardTitle>
            <CardDescription>
              Requests reserved by pods versus cluster capacity and per-namespace CPU share.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex min-w-0 flex-col gap-5 pt-0">
            {allocationsQuery.isPending && (
              <div className="flex flex-col gap-2" aria-busy="true">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-3/4" />
              </div>
            )}
            {allocationsQuery.isError && (
              <QueryError
                error={allocationsQuery.error}
                subject="resource allocations"
                onRetry={() => void allocationsQuery.refetch()}
              />
            )}
            {allocations && (
              <div className="grid min-w-0 gap-6 md:grid-cols-2">
                <DonutChart
                  title="CPU allocation by namespace"
                  data={namespaceData}
                  valueFormatter={(value) => formatCpu(value)}
                  emptyMessage="No pods are requesting CPU yet."
                />
                <HorizontalBarList
                  title="Cluster utilization"
                  description="Allocated (requested) resources against capacity."
                  data={utilization}
                  emptyMessage="No capacity information is available."
                />
              </div>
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

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Gauge aria-hidden="true" className="size-4 text-primary" />
              Quota pressure
            </CardTitle>
            <CardDescription>
              ResourceQuota usage for CPU, memory and pods. Full quotas can block new replicas.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5 pt-0">
            <HorizontalBarList
              title="Highest quota utilisation"
              data={quotaData}
              unit="%"
              valueFormatter={(value) => value.toFixed(1)}
              emptyMessage="No ResourceQuotas in this scope, or your user may not list them."
            />
            <ResourceHealthBars overview={overview} />
          </CardContent>
        </Card>
      </div>

      <RequestTrendsCard />
    </section>
  )
}

function ResourceHealthBars({
  overview,
}: {
  overview: NonNullable<ReturnType<typeof useDashboardOverview>['data']>
}) {
  if (overview.resourceHealth.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-bold">Resources by kind</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs tracking-wide text-neutral-dark uppercase">
              <th className="py-1.5 pr-3 font-semibold">Kind</th>
              <th className="py-1.5 pr-3 text-right font-semibold">Ready</th>
              <th className="py-1.5 pr-3 text-right font-semibold">Not ready</th>
              <th className="py-1.5 text-right font-semibold">Unknown</th>
            </tr>
          </thead>
          <tbody>
            {overview.resourceHealth.map((item) => (
              <tr key={item.kind} className="border-b border-border/60 last:border-0">
                <td className="py-1.5 pr-3 font-medium">{item.kind}</td>
                <td className="py-1.5 pr-3 text-right text-success">{item.ready}</td>
                <td className="py-1.5 pr-3 text-right text-danger">{item.notReady}</td>
                <td className="py-1.5 text-right text-neutral-dark">{item.unknown}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function rangePoints(response: PrometheusResponse | undefined): { time: number; value: number }[] {
  const sample = response?.data?.result?.[0]
  if (!sample?.values) {
    return []
  }
  return sample.values
    .map(([timestamp, value]) => ({ time: timestamp * 1000, value: Number(value) }))
    .filter((point) => Number.isFinite(point.value))
}

function TrendChart({
  title,
  description,
  query,
  format,
}: {
  title: string
  description: string
  query: string
  format: (value: number) => string
}) {
  const range = usePrometheusRange(query, 3600, true)
  const points = rangePoints(range.data)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h3 className="text-sm font-bold">{title}</h3>
      <p className="text-xs text-neutral-dark">{description}</p>
      {range.isPending && <Skeleton className="h-32 w-full" />}
      {points.length > 0 ? (
        <div className="mt-2 h-32 w-full" aria-label={`${title} trend`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--ks-border)" strokeDasharray="3 3" />
              <XAxis
                dataKey="time"
                tick={{ fontSize: 10, fill: 'var(--ks-neutral-dark)' }}
                stroke="var(--ks-border)"
                minTickGap={24}
                tickFormatter={(value: number) =>
                  new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                }
              />
              <YAxis
                width={54}
                tick={{ fontSize: 10, fill: 'var(--ks-neutral-dark)' }}
                stroke="var(--ks-border)"
                tickFormatter={(value: number) => format(value)}
              />
              <Tooltip
                contentStyle={{
                  background: 'var(--ks-card)',
                  border: '1px solid var(--ks-border)',
                  borderRadius: 8,
                  fontSize: 12,
                }}
                labelFormatter={(value) => new Date(Number(value)).toLocaleString()}
                formatter={(value) => [format(Number(value)), title]}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke="var(--ks-primary)"
                fill="var(--ks-primary)"
                fillOpacity={0.15}
                strokeWidth={2}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        !range.isPending && (
          <p className="mt-3 rounded-control border border-dashed border-border p-4 text-xs text-neutral-dark">
            No samples in the last hour. Send prediction requests and wait for Prometheus to scrape
            them.
          </p>
        )
      )}
    </div>
  )
}

function RequestTrendsCard() {
  const { data: config } = useUiConfig()
  if (!config?.prometheusConfigured) {
    return null
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity aria-hidden="true" className="size-4 text-primary" />
          Request trends (last hour)
        </CardTitle>
        <CardDescription>
          Cluster-wide request rate and p95 latency from KServe request histograms. Empty panels
          mean no model has exposed these metrics yet.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 pt-0 lg:grid-cols-2">
        <TrendChart
          title="Request rate"
          description="Predict requests per second over 5 minute windows."
          query="sum(rate(request_predict_seconds_count[5m]))"
          format={(value) => value.toFixed(2)}
        />
        <TrendChart
          title="p95 latency"
          description="95th percentile predict latency over 5 minute windows."
          query="histogram_quantile(0.95, sum by (le) (rate(request_predict_seconds_bucket[5m])))"
          format={(value) => `${Math.round(value * 1000)}ms`}
        />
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
            {problems.slice(0, 5).map((check) => (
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
        <div className="flex flex-wrap gap-4">
          <Link to="/settings" className="w-fit text-sm font-semibold text-primary hover:underline">
            All checks and versions
          </Link>
          <Link to="/crds" className="w-fit text-sm font-semibold text-primary hover:underline">
            Browse all CRDs
          </Link>
        </div>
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
      <Badge variant={type === 'Warning' ? 'danger' : 'secondary'}>{type}</Badge>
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
