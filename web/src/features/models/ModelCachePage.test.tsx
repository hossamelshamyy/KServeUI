// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setToken } from '@/api/session'
import { routeTree } from '@/app/router'
import { TooltipProvider } from '@/design-system/ui/tooltip'
import { AuthProvider } from '@/features/auth/AuthContext'
import { NamespaceProvider } from '@/features/namespaces/NamespaceContext'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const localModelResources = [
  ['LocalModelCache', 'localmodelcaches'],
  ['LocalModelNamespaceCache', 'localmodelnamespacecaches'],
  ['LocalModelNodeGroup', 'localmodelnodegroups'],
  ['LocalModelNode', 'localmodelnodes'],
] as const

function catalog() {
  return {
    kserveVersion: 'v0.21.0',
    sourceCommit: 'abc',
    sections: [
      {
        id: 'model-cache',
        title: 'Local model cache',
        resources: localModelResources.map(([kind, resource]) => ({
          group: 'serving.kserve.io',
          version: 'v1alpha1',
          kind,
          resource,
          section: 'model-cache',
          kserve: true,
          scope: kind === 'LocalModelNamespaceCache' ? 'Namespace' : 'Cluster',
        })),
      },
    ],
  }
}

function mockApi(installed: boolean) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const url = raw.split('?')[0]
    if (url.endsWith('/api/v1/auth/verify')) {
      return json({
        user: { username: 'admin', uid: 'u1', groups: [] },
        resourceRules: [],
        nonResourceRules: [],
      })
    }
    if (url.endsWith('/api/v1/version')) {
      return json({ uiVersion: '0.21.0', kserveVersion: 'v0.21.0', kubernetesVersion: 'v1.34.0' })
    }
    if (url.endsWith('/api/v1/catalog')) {
      return json(catalog())
    }
    if (url.endsWith('/api/v1/discovery')) {
      return json({
        resources: installed
          ? localModelResources.map(([, resource]) => ({
              group: 'serving.kserve.io',
              version: 'v1alpha1',
              resource,
              kind: 'LocalModel',
              namespaced: resource === 'localmodelnamespacecaches',
            }))
          : [],
      })
    }
    if (url.endsWith('/api/v1/cluster/checks')) {
      return json({
        checks: [
          {
            id: 'localmodel',
            title: 'LocalModel cache',
            status: installed ? 'ok' : 'warning',
            message: installed
              ? 'LocalModel is ready.'
              : 'LocalModel cache CRDs are not installed.',
          },
        ],
      })
    }
    if (
      installed &&
      url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha1/localmodelcaches')
    ) {
      return json({
        items: [
          {
            metadata: { name: 'qwen-cache', creationTimestamp: '2026-12-20T00:00:00Z' },
            spec: {
              sourceModelUri: 'hf://Qwen/Qwen2-0.5B-Instruct',
              modelSize: '1Gi',
              nodeGroups: ['workers'],
            },
            status: {
              conditions: [{ type: 'Ready', status: 'True' }],
              copies: { available: 2, failed: 1, total: 3 },
            },
          },
        ],
      })
    }
    if (
      installed &&
      url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha1/localmodelnamespacecaches')
    ) {
      return json({ items: [] })
    }
    if (
      installed &&
      url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha1/localmodelnodegroups')
    ) {
      return json({
        items: [
          {
            metadata: { name: 'workers', creationTimestamp: '2026-12-20T00:00:00Z' },
            spec: { storageLimit: '100Gi' },
            status: { available: '90Gi', used: '10Gi' },
          },
        ],
      })
    }
    if (installed && url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha1/localmodelnodes')) {
      return json({
        items: [
          {
            metadata: { name: 'node-1', creationTimestamp: '2026-12-20T00:00:00Z' },
            spec: {
              localModels: [
                {
                  modelName: 'qwen-cache',
                  sourceModelUri: 'hf://Qwen/Qwen2-0.5B-Instruct',
                  nodeGroup: 'workers',
                },
              ],
            },
            status: { conditions: [{ type: 'Ready', status: 'True' }] },
          },
        ],
      })
    }
    return json({ kind: 'Status', status: 'Failure', message: `not found: ${url}`, code: 404 }, 404)
  })
}

async function renderCache() {
  setToken('test-token')
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  })
  const testRouter = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/models/cache'] }),
  })
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={200}>
        <AuthProvider>
          <NamespaceProvider>
            <RouterProvider router={testRouter} />
          </NamespaceProvider>
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { level: 1, name: 'Local model cache' })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ModelCachePage', () => {
  it('shows caches, node groups and nodes with copies and storage', async () => {
    mockApi(true)
    await renderCache()

    expect(await screen.findAllByText('qwen-cache')).not.toHaveLength(0)
    expect(screen.getAllByText('hf://Qwen/Qwen2-0.5B-Instruct')).not.toHaveLength(0)
    expect(screen.getByText('2/3')).toBeInTheDocument()
    expect(screen.getByText(/1 failed/)).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'LocalModel node groups' })).toBeInTheDocument()
    expect(screen.getByText('90Gi')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'LocalModel nodes' })).toBeInTheDocument()
    expect(screen.getByText('node-1')).toBeInTheDocument()
  })

  it('explains how to install LocalModel when the CRDs are missing', async () => {
    mockApi(false)
    await renderCache()
    expect(
      await screen.findByText('LocalModel cache is not installed in this cluster'),
    ).toBeInTheDocument()
    expect(screen.getByText(/localmodel-full-install-with-manifests\.sh/)).toBeInTheDocument()
  })
})
