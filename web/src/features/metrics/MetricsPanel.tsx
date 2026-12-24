// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { api } from '@/api/client'
import { errorMessage } from '@/api/errors'
import { usePrometheusQuery, usePrometheusRange, useUiConfig } from '@/api/hooks'
import type { Gvr, KubeResource, PrometheusResponse } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import { useAuth } from '@/features/auth/AuthContext'
import { canDo } from '@/features/auth/permissions'

const METRIC_ANNOTATION_AGGREGATION = 'serving.kserve.io/enable-metric-aggregation'
const METRIC_ANNOTATION_SCRAPING = 'serving.kserve.io/enable-prometheus-scraping'

type MetricKind = 'rate' | 'seconds' | 'percentile'

export interface MetricQuery {
  id: 'rate' | 'avgLatency' | 'p95Latency'
  title: string
  description: string
  query: string
  kind: MetricKind
}

function promLabelValue(name: string): string {
  return name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/**
 * Default queries for an InferenceService using the histograms KServe's model
 * servers expose (request_predict_seconds, labelled by model_name).
 */
export function metricQueries(name: string): MetricQuery[] {
  const selector = `model_name="${promLabelValue(name)}"`
  return [
    {
      id: 'rate',
      title: 'Request rate',
      description: 'Predict requests per second over the last 5 minutes.',
      query: `sum(rate(request_predict_seconds_count{${selector}}[5m]))`,
      kind: 'rate',
    },
    {
      id: 'avgLatency',
      title: 'Average latency',
      description: 'Mean predict latency over the last 5 minutes.',
      query: `sum(rate(request_predict_seconds_sum{${selector}}[5m])) / sum(rate(request_predict_seconds_count{${selector}}[5m]))`,
      kind: 'seconds',
    },
    {
      id: 'p95Latency',
      title: 'p95 latency',
      description: '95th percentile predict latency over the last 5 minutes.',
      query: `histogram_quantile(0.95, sum by (le) (rate(request_predict_seconds_bucket{${selector}}[5m])))`,
      kind: 'percentile',
    },
  ]
}

export function formatMetricValue(raw: string | undefined, kind: MetricKind): string {
  if (raw === undefined || raw === '') {
    return 'No data'
  }
  const value = Number(raw)
  if (!Number.isFinite(value)) {
    return 'No data'
  }
  if (kind === 'rate') {
    return `${value.toFixed(3)} req/s`
  }
  return `${(value * 1000).toFixed(1)} ms`
}

function formatAxisValue(value: number, kind: MetricKind): string {
  if (kind === 'rate') {
    return value.toFixed(2)
  }
  return `${Math.round(value * 1000)}ms`
}

function firstValue(response: PrometheusResponse | undefined): string | undefined {
  const sample = response?.data?.result?.[0]
  if (!sample?.value) {
    return undefined
  }
  return sample.value[1]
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

function MetricChart({
  query,
  enabled,
  rangeSeconds = 3600,
}: {
  query: MetricQuery
  enabled: boolean
  rangeSeconds?: number
}) {
  const instant = usePrometheusQuery(query.query, enabled)
  const range = usePrometheusRange(query.query, rangeSeconds, enabled)
  const current = firstValue(instant.data)
  const points = rangePoints(range.data)
  const error = instant.error ?? range.error

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{query.title}</CardTitle>
        <CardDescription>{query.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-0">
        <p className="text-2xl font-bold" data-testid={`metric-${query.id}`}>
          {instant.isPending ? '…' : formatMetricValue(current, query.kind)}
        </p>
        {error && <Alert variant="danger">{errorMessage(error)}</Alert>}
        {!error && points.length > 0 && (
          <div className="h-40 w-full" aria-label={`${query.title} chart`}>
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
                  width={52}
                  tick={{ fontSize: 10, fill: 'var(--ks-neutral-dark)' }}
                  stroke="var(--ks-border)"
                  tickFormatter={(value: number) => formatAxisValue(value, query.kind)}
                />
                <Tooltip
                  contentStyle={{
                    background: 'var(--ks-card)',
                    border: '1px solid var(--ks-border)',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  labelFormatter={(value) => new Date(Number(value)).toLocaleString()}
                  formatter={(value) => [formatMetricValue(String(value), query.kind), query.title]}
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
        )}
        {!error && !range.isPending && points.length === 0 && (
          <p className="text-xs text-neutral-dark">
            No data for the last hour yet. Send a request to the model and wait for Prometheus to
            scrape it.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

interface MetricsPanelProps {
  gvr: Gvr
  kind: string
  namespace: string
  name: string
  resource: KubeResource
}

/**
 * Request metrics for one service: request rate, average and p95 latency from
 * the KServe request histograms. Offers to add the two metrics annotations
 * when they are missing.
 */
export function MetricsPanel({ gvr, kind, namespace, name, resource }: MetricsPanelProps) {
  const { data: config, isPending: configPending } = useUiConfig()
  const auth = useAuth()
  const queryClient = useQueryClient()
  const [enabling, setEnabling] = useState(false)
  const [enableError, setEnableError] = useState<string | null>(null)

  const annotations = resource.metadata?.annotations ?? {}
  const metricsEnabled =
    annotations[METRIC_ANNOTATION_AGGREGATION] === 'true' &&
    annotations[METRIC_ANNOTATION_SCRAPING] === 'true'
  const configured = config?.prometheusConfigured === true

  const rulesCurrent = auth.rulesNamespace === (namespace || 'default')
  const canUpdate =
    rulesCurrent && canDo(auth.resourceRules, 'update', gvr.group, gvr.resource, name)
  const queries = metricQueries(name)

  const enableMetrics = async () => {
    setEnabling(true)
    setEnableError(null)
    try {
      await api.patch(
        `/resources/${gvr.group === '' ? 'core' : gvr.group}/${gvr.version}/${gvr.resource}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
        {
          metadata: {
            annotations: {
              [METRIC_ANNOTATION_AGGREGATION]: 'true',
              [METRIC_ANNOTATION_SCRAPING]: 'true',
            },
          },
        },
        'application/merge-patch+json',
      )
      await queryClient.invalidateQueries({
        queryKey: ['resource', gvr.group, gvr.version, gvr.resource, namespace, name],
      })
    } catch (caught) {
      setEnableError(errorMessage(caught))
    } finally {
      setEnabling(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {configPending ? (
        <Skeleton className="h-16 w-full" />
      ) : !configured ? (
        <Alert variant="info">
          <div className="flex flex-col gap-1">
            <p className="font-semibold">Prometheus is not configured</p>
            <p>
              Set <code>KSERVE_UI_PROMETHEUS_URL</code> on the backend to the Prometheus base URL
              (for example <code>http://prometheus.monitoring.svc:9090</code>) and restart it to
              enable metrics charts.
            </p>
          </div>
        </Alert>
      ) : (
        <>
          {!metricsEnabled && (
            <Alert variant="warning">
              <div className="flex flex-col gap-2">
                <p className="font-semibold">Metrics are not enabled for this service</p>
                <p>
                  Add the annotations <code>{METRIC_ANNOTATION_AGGREGATION}=true</code> and{' '}
                  <code>{METRIC_ANNOTATION_SCRAPING}=true</code> to the InferenceService. The
                  controller rolls out a new revision, after which Prometheus can scrape the
                  metrics.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => void enableMetrics()}
                    disabled={!canUpdate || enabling || !namespace}
                    title={canUpdate ? undefined : 'Needs the update permission'}
                  >
                    {enabling ? 'Enabling…' : 'Enable metrics'}
                  </Button>
                  {!canUpdate && (
                    <span className="text-xs text-neutral-dark">
                      Your user needs the &quot;update&quot; verb on {gvr.resource} in namespace{' '}
                      {namespace || 'default'} to change annotations.
                    </span>
                  )}
                </div>
                {enableError && <Alert variant="danger">{enableError}</Alert>}
              </div>
            </Alert>
          )}

          {kind === 'LLMInferenceService' && (
            <Alert variant="info">
              These charts use the standard KServe request histograms. LLM runtimes that expose
              their own metrics (for example vLLM) are not charted yet, so the panels may stay
              empty.
            </Alert>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            {queries.map((query) => (
              <MetricChart key={query.id} query={query} enabled={configured && metricsEnabled} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
