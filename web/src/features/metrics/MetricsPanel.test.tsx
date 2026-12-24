// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { KubeResource } from '@/api/types'
import { AuthProvider } from '@/features/auth/AuthContext'
import { MetricsPanel, formatMetricValue, metricQueries } from './MetricsPanel'

const gvr = { group: 'serving.kserve.io', version: 'v1beta1', resource: 'inferenceservices' }

function resourceWithAnnotations(annotations?: Record<string, string>): KubeResource {
  return {
    metadata: {
      name: 'demo',
      namespace: 'default',
      ...(annotations ? { annotations } : {}),
    },
  }
}

function renderPanel(resource: KubeResource) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <MetricsPanel
          gvr={gvr}
          kind="InferenceService"
          namespace="default"
          name="demo"
          resource={resource}
        />
      </AuthProvider>
    </QueryClientProvider>,
  )
}

function mockPrometheusConfigured(configured: boolean) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/v1/config') {
      return new Response(
        JSON.stringify({
          uiVersion: '0.21.0',
          kserveVersion: 'v0.21.0',
          prometheusConfigured: configured,
          playgroundTargetConfigured: false,
        }),
        { status: 200 },
      )
    }
    if (url.pathname === '/api/v1/metrics/query') {
      const query = url.searchParams.get('query') ?? ''
      let value = '0.5'
      if (query.includes('_sum')) {
        value = '0.25'
      } else if (query.includes('_bucket')) {
        value = '0.4'
      }
      return new Response(
        JSON.stringify({
          status: 'success',
          data: { resultType: 'vector', result: [{ value: [1, value] }] },
        }),
        { status: 200 },
      )
    }
    if (url.pathname === '/api/v1/metrics/query_range') {
      return new Response(
        JSON.stringify({ status: 'success', data: { resultType: 'matrix', result: [] } }),
        { status: 200 },
      )
    }
    return new Response('{}', { status: 404 })
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('metric queries', () => {
  it('builds queries for the KServe request histograms labelled by model_name', () => {
    const queries = metricQueries('my-model')
    expect(queries.map((query) => query.id)).toEqual(['rate', 'avgLatency', 'p95Latency'])
    expect(queries[0].query).toBe(
      'sum(rate(request_predict_seconds_count{model_name="my-model"}[5m]))',
    )
    expect(queries[1].query).toContain('request_predict_seconds_sum{model_name="my-model"}')
    expect(queries[2].query).toContain('histogram_quantile(0.95')
    expect(queries[2].query).toContain('request_predict_seconds_bucket{model_name="my-model"}')
    expect(metricQueries('a"b')[0].query).toContain('model_name="a\\"b"')
  })

  it('formats values and missing data', () => {
    expect(formatMetricValue('0.5', 'rate')).toBe('0.500 req/s')
    expect(formatMetricValue('0.25', 'seconds')).toBe('250.0 ms')
    expect(formatMetricValue(undefined, 'seconds')).toBe('No data')
    expect(formatMetricValue('NaN', 'rate')).toBe('No data')
  })
})

describe('MetricsPanel', () => {
  it('explains how to configure Prometheus when it is not configured', async () => {
    const fetchMock = mockPrometheusConfigured(false)
    renderPanel(resourceWithAnnotations())

    expect(await screen.findByText('Prometheus is not configured')).toBeInTheDocument()
    expect(screen.getByText(/KSERVE_UI_PROMETHEUS_URL/)).toBeInTheDocument()
    const metricCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/metrics/'),
    )
    expect(metricCalls).toHaveLength(0)
  })

  it('offers to enable the metrics annotations when they are missing', async () => {
    mockPrometheusConfigured(true)
    renderPanel(resourceWithAnnotations())

    expect(await screen.findByText('Metrics are not enabled for this service')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Enable metrics' })
    expect(button).toBeDisabled()
    expect(screen.getByText(/needs the "update" verb/)).toBeInTheDocument()
  })

  it('renders the three metric cards from Prometheus', async () => {
    mockPrometheusConfigured(true)
    renderPanel(
      resourceWithAnnotations({
        'serving.kserve.io/enable-metric-aggregation': 'true',
        'serving.kserve.io/enable-prometheus-scraping': 'true',
      }),
    )

    expect(await screen.findByText('0.500 req/s')).toBeInTheDocument()
    expect(screen.getByText('250.0 ms')).toBeInTheDocument()
    expect(screen.getByText('400.0 ms')).toBeInTheDocument()
    expect(screen.getAllByText(/No data for the last hour yet/)).toHaveLength(3)
  })
})
