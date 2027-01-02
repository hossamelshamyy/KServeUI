// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

const kernelKinds = [
  ['KernelCache', 'kernelcaches'],
  ['KernelCacheCapture', 'kernelcachecaptures'],
  ['KernelCacheNodeGroup', 'kernelcachenodegroups'],
  ['KernelCacheNode', 'kernelcachenodes'],
] as const

function catalog() {
  return {
    kserveVersion: 'v0.21.0',
    sourceCommit: 'abc',
    sections: [
      {
        id: 'kernel-cache',
        title: 'Kernel cache',
        resources: kernelKinds.map(([kind, resource]) => ({
          group: 'serving.kserve.io',
          version: 'v1alpha1',
          kind,
          resource,
          section: 'kernel-cache',
          kserve: true,
          scope: kind.endsWith('Node') || kind.endsWith('NodeGroup') ? 'Cluster' : 'Namespace',
          description: `${kind} description`,
        })),
      },
    ],
  }
}

const cache = {
  apiVersion: 'serving.kserve.io/v1alpha1',
  kind: 'KernelCache',
  metadata: {
    name: 'vllm-kernels',
    namespace: 'default',
    creationTimestamp: '2026-12-20T00:00:00Z',
  },
  spec: {
    artifact: { imageReference: 'registry.example.com/vllm-kernels@sha256:abcdef' },
    mountType: 'oci',
    nodeGroupRef: { name: 'gpu-nodes' },
  },
  status: { conditions: [{ type: 'Ready', status: 'True' }] },
}

const capture = {
  apiVersion: 'serving.kserve.io/v1alpha1',
  kind: 'KernelCacheCapture',
  metadata: { name: 'capture-1', namespace: 'default', creationTimestamp: '2026-12-20T00:00:00Z' },
  spec: {
    sourceRef: { kind: 'InferenceService', name: 'vllm-isvc' },
    targetImage: 'registry.example.com/vllm-kernels:capture',
  },
  status: { phase: 'Complete', kernelCacheRef: { name: 'vllm-kernels' } },
}

const group = {
  apiVersion: 'serving.kserve.io/v1alpha1',
  kind: 'KernelCacheNodeGroup',
  metadata: { name: 'gpu-nodes', creationTimestamp: '2026-12-20T00:00:00Z' },
  spec: { nodeSelector: { 'node-role': 'gpu' }, tolerations: [{ key: 'gpu' }] },
}

const node = {
  apiVersion: 'serving.kserve.io/v1alpha1',
  kind: 'KernelCacheNode',
  metadata: { name: 'node-1', creationTimestamp: '2026-12-20T00:00:00Z' },
  status: { counts: { cachesReady: 2, cachesPreparing: 1, cachesError: 0, totalPodsUsing: 3 } },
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
    if (url.endsWith('/api/v1/catalog')) return json(catalog())
    if (url.endsWith('/api/v1/discovery')) {
      return json({
        resources: installed
          ? kernelKinds.map(([, resource]) => ({
              group: 'serving.kserve.io',
              version: 'v1alpha1',
              resource,
              kind: 'KernelCache',
              namespaced:
                !resource.endsWith('s') ||
                resource === 'kernelcaches' ||
                resource === 'kernelcachecaptures',
            }))
          : [],
      })
    }
    if (url.endsWith('/api/v1/cluster/checks')) {
      return json({
        checks: [
          {
            id: 'kernelcache',
            title: 'Kernel cache',
            status: installed ? 'ok' : 'info',
            message: installed ? 'Ready' : 'Not installed',
          },
        ],
      })
    }
    if (installed && url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha1/kernelcaches'))
      return json({ items: [cache] })
    if (
      installed &&
      url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha1/kernelcachecaptures')
    )
      return json({ items: [capture] })
    if (
      installed &&
      url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha1/kernelcachenodegroups')
    )
      return json({ items: [group] })
    if (installed && url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha1/kernelcachenodes'))
      return json({ items: [node] })
    return json({ kind: 'Status', status: 'Failure', message: `not found: ${url}`, code: 404 }, 404)
  })
}

async function renderPage() {
  setToken('test-token')
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  })
  const testRouter = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/kernel-cache'] }),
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
  await screen.findByRole('heading', { level: 1, name: 'Kernel cache' })
}

afterEach(() => vi.restoreAllMocks())

describe('KernelCachePage', () => {
  it('shows the four KernelCache resource tabs when the cluster supports them', async () => {
    mockApi(true)
    const user = userEvent.setup()
    await renderPage()
    expect(await screen.findByText('vllm-kernels')).toBeInTheDocument()
    expect(screen.getByText('registry.example.com/vllm-kernels@sha256:abcdef')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Captures' }))
    expect(await screen.findByText('capture-1')).toBeInTheDocument()
    expect(screen.getByText('InferenceService/vllm-isvc')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Node groups' }))
    expect(await screen.findByText('gpu-nodes')).toBeInTheDocument()
    expect(screen.getByText('node-role=gpu')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Nodes' }))
    expect(await screen.findByText('node-1')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
  })

  it('explains when KernelCache is not installed', async () => {
    mockApi(false)
    await renderPage()
    expect(
      await screen.findByText('KernelCache is not installed in this cluster'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'KernelCaches' })).not.toBeInTheDocument()
  })
})
