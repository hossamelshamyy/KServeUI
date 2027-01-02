// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { setToken } from '@/api/session'
import { routeTree } from '@/app/router'
import { TooltipProvider } from '@/design-system/ui/tooltip'
import { AuthProvider } from '@/features/auth/AuthContext'
import { NamespaceProvider } from '@/features/namespaces/NamespaceContext'

beforeAll(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverMock)
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 800 })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 600 })
})

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const catalog = {
  kserveVersion: 'v0.21.0',
  sourceCommit: 'abc',
  sections: [
    {
      id: 'model-serving',
      title: 'Model serving',
      resources: [
        {
          group: 'serving.kserve.io',
          version: 'v1beta1',
          kind: 'InferenceService',
          resource: 'inferenceservices',
          section: 'model-serving',
          kserve: true,
          description: 'Serves a model.',
        },
      ],
    },
  ],
}

const resource = {
  apiVersion: 'serving.kserve.io/v1beta1',
  kind: 'InferenceService',
  metadata: {
    name: 'demo',
    namespace: 'default',
    creationTimestamp: '2026-12-20T00:00:00Z',
  },
  spec: { predictor: { model: { storageUri: 's3://models/demo' } } },
  status: { conditions: [{ type: 'Ready', status: 'True' }] },
}

const target = {
  id: 'serving.kserve.io/inferenceservices/default/demo',
  group: 'serving.kserve.io',
  version: 'v1beta1',
  resource: 'inferenceservices',
  kind: 'InferenceService',
  namespace: 'default',
  name: 'demo',
  layer: 'target',
  state: 'ready',
  detail: 'Ready',
}

const graph = {
  target,
  nodes: [
    {
      id: 'apps/deployments/default/demo-predictor',
      group: 'apps',
      version: 'v1',
      resource: 'deployments',
      kind: 'Deployment',
      namespace: 'default',
      name: 'demo-predictor',
      layer: 'workload',
      state: 'ready',
      detail: '1/1 ready',
    },
    {
      id: 'core/pods/default/demo-pod',
      group: 'core',
      version: 'v1',
      resource: 'pods',
      kind: 'Pod',
      namespace: 'default',
      name: 'demo-pod',
      layer: 'pod',
      state: 'ready',
      detail: 'Running · 1/1 containers ready',
      containers: [
        { name: 'kserve-container', image: 'example/demo:1', ready: true, restartCount: 1 },
      ],
    },
  ],
  edges: [
    {
      from: target.id,
      to: 'apps/deployments/default/demo-predictor',
      type: 'owner',
      evidence: 'InferenceService owns Deployment',
    },
    {
      from: 'apps/deployments/default/demo-predictor',
      to: 'core/pods/default/demo-pod',
      type: 'selector',
      evidence: 'Deployment selector matches pod labels',
    },
  ],
}

function mockApi() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const url = raw.split('?')[0]
    if (url.endsWith('/api/v1/auth/verify')) {
      return json({
        user: { username: 'admin', uid: 'u1', groups: [] },
        resourceRules: [{ verbs: ['*'], apiGroups: ['*'], resources: ['*'] }],
        nonResourceRules: [],
      })
    }
    if (url.endsWith('/api/v1/version')) {
      return json({ uiVersion: '0.21.0', kserveVersion: 'v0.21.0', kubernetesVersion: 'v1.34.0' })
    }
    if (url.endsWith('/api/v1/catalog')) {
      return json(catalog)
    }
    if (url.endsWith('/api/v1/discovery')) {
      return json({
        resources: [
          {
            group: 'serving.kserve.io',
            version: 'v1beta1',
            resource: 'inferenceservices',
            kind: 'InferenceService',
            namespaced: true,
          },
        ],
      })
    }
    if (url.endsWith('/api/v1/resources/core/v1/namespaces')) {
      return json({ items: [{ metadata: { name: 'default' } }] })
    }
    if (
      url.endsWith('/api/v1/resources/serving.kserve.io/v1beta1/inferenceservices/default/demo')
    ) {
      return json(resource)
    }
    if (url.endsWith('/owned/serving.kserve.io/v1beta1/inferenceservices/default/demo/graph')) {
      return json(graph)
    }
    if (url.includes('/events')) {
      return json({ items: [] })
    }
    return json({ kind: 'Status', status: 'Failure', message: `not found: ${url}`, code: 404 }, 404)
  })
}

async function renderDetail() {
  setToken('test-token')
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  })
  const testRouter = createRouter({
    routeTree,
    history: createMemoryHistory({
      initialEntries: ['/k/serving.kserve.io/v1beta1/inferenceservices/n/default/demo'],
    }),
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
  await screen.findByRole('heading', { level: 1, name: 'demo' })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('DependencyGraph', () => {
  it('opens the Dependencies tab and shows graph and accessible fallback', async () => {
    mockApi()
    const user = userEvent.setup()
    await renderDetail()

    expect(screen.queryByRole('tab', { name: 'Assembly' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Dependencies' }))
    expect(
      await screen.findByRole('heading', { name: 'Dependency graph' }, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('region', { name: /Dependency graph of InferenceService demo/ }),
    ).toBeInTheDocument()

    await user.click(screen.getByText(/Accessible dependency table/))
    const table = await screen.findByRole('table', { name: 'Dependency graph resources' })
    expect(within(table).getByText('demo-predictor')).toBeInTheDocument()
    expect(within(table).getByText('demo-pod')).toBeInTheDocument()
    expect(screen.getByText(/Deployment\/demo-predictor → Pod\/demo-pod/)).toBeInTheDocument()
  })
})
