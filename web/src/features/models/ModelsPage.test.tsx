// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setToken } from '@/api/session'
import { routeTree } from '@/app/router'
import { TooltipProvider } from '@/design-system/ui/tooltip'
import { AuthProvider } from '@/features/auth/AuthContext'
import { NamespaceProvider } from '@/features/namespaces/NamespaceContext'
import { expectNoA11yViolations } from '@/test/a11y'

const GiB = 1024 ** 3

const catalog = {
  kserveVersion: 'v0.21.0',
  sourceCommit: 'abc123',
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
        },
        {
          group: 'serving.kserve.io',
          version: 'v1alpha2',
          kind: 'LLMInferenceService',
          resource: 'llminferenceservices',
          section: 'model-serving',
          kserve: true,
        },
      ],
    },
  ],
}

const inferenceServices = {
  items: [
    {
      apiVersion: 'serving.kserve.io/v1beta1',
      kind: 'InferenceService',
      metadata: {
        name: 'model-a',
        namespace: 'team-a',
        creationTimestamp: '2026-12-22T00:00:00Z',
      },
      spec: {
        predictor: {
          minReplicas: 2,
          model: {
            modelFormat: { name: 'sklearn' },
            resources: {
              requests: { cpu: '500m', memory: '1Gi', 'nvidia.com/gpu': '1' },
            },
          },
        },
      },
      status: { conditions: [{ type: 'Ready', status: 'True' }] },
    },
    {
      apiVersion: 'serving.kserve.io/v1beta1',
      kind: 'InferenceService',
      metadata: {
        name: 'idle',
        namespace: 'team-a',
        creationTimestamp: '2026-12-22T00:00:00Z',
      },
      spec: { predictor: { model: { modelFormat: { name: 'xgboost' } } } },
      status: { conditions: [{ type: 'Ready', status: 'False' }] },
    },
  ],
}

const llmServices = {
  items: [
    {
      apiVersion: 'serving.kserve.io/v1alpha2',
      kind: 'LLMInferenceService',
      metadata: {
        name: 'llm-a',
        namespace: 'team-b',
        creationTimestamp: '2026-12-22T00:00:00Z',
      },
      spec: {
        replicas: 2,
        model: { uri: 'hf://demo/llm' },
        template: {
          containers: [{ name: 'main', resources: { requests: { cpu: '1' } } }],
        },
      },
      status: { conditions: [{ type: 'Ready', status: 'True' }] },
    },
  ],
}

const allocations = {
  capacity: {
    cpu: 8000,
    memory: 16 * GiB,
    accelerators: { 'nvidia.com/gpu': 2 },
    nodes: [],
  },
  allocated: {
    cpu: 3000,
    memory: 6 * GiB,
    accelerators: { 'nvidia.com/gpu': 1 },
  },
  namespaces: [
    {
      namespace: 'team-a',
      allocated: { cpu: 1000, memory: 2 * GiB, accelerators: { 'nvidia.com/gpu': 1 } },
    },
    { namespace: 'team-b', allocated: { cpu: 2000, memory: 4 * GiB } },
  ],
  workloads: [
    {
      kind: 'InferenceService',
      namespace: 'team-a',
      name: 'model-a',
      requests: { cpu: 1000, memory: 2 * GiB, accelerators: { 'nvidia.com/gpu': 1 } },
      pods: 2,
      readyPods: 2,
    },
    {
      kind: 'LLMInferenceService',
      namespace: 'team-b',
      name: 'llm-a',
      requests: { cpu: 2000, memory: 4 * GiB },
      pods: 1,
      readyPods: 1,
    },
  ],
  quotas: [
    {
      namespace: 'team-a',
      name: 'alloc-quota',
      hard: { 'requests.cpu': '8' },
      used: { 'requests.cpu': '3' },
    },
  ],
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockApi(options: { allocationsStatus?: number } = {}) {
  const allocationsStatus = options.allocationsStatus ?? 200
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const url = raw.split('?')[0]
    if (url.endsWith('/api/v1/auth/verify')) {
      return json({
        user: { username: 'system:serviceaccount:demo:demo-sa', uid: 'u1', groups: [] },
        resourceRules: [],
        nonResourceRules: [],
      })
    }
    if (url.endsWith('/api/v1/version')) {
      return json({
        uiVersion: '0.21.0',
        kserveVersion: 'v0.21.0',
        kubernetesVersion: 'v1.34.0',
      })
    }
    if (url.endsWith('/api/v1/catalog')) {
      return json(catalog)
    }
    if (url.endsWith('/api/v1/discovery')) {
      return json({ resources: [] })
    }
    if (url.endsWith('/api/v1/resources/serving.kserve.io/v1beta1/inferenceservices')) {
      return json(inferenceServices)
    }
    if (url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha2/llminferenceservices')) {
      return json(llmServices)
    }
    if (url.endsWith('/api/v1/cluster/allocations')) {
      if (allocationsStatus === 403) {
        return json(
          {
            kind: 'Status',
            status: 'Failure',
            message:
              'pods is forbidden: User "demo" cannot list resource "pods" in API group "" at the cluster scope',
            reason: 'Forbidden',
            code: 403,
          },
          403,
        )
      }
      return json(allocations)
    }
    return json({ kind: 'Status', status: 'Failure', message: `not found: ${url}`, code: 404 }, 404)
  })
}

async function renderModelsPage() {
  setToken('test-token')
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  })
  const testRouter = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/models'] }),
  })
  const view = render(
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
  await screen.findByRole('heading', { level: 1, name: 'Deployed models' })
  return view
}

beforeEach(() => {
  vi.restoreAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ModelsPage', () => {
  it('lists deployed models with allocations, namespaces and quotas', async () => {
    mockApi()
    await renderModelsPage()

    const table = await screen.findByRole('table', { name: 'Deployed models' })
    expect(within(table).getByText('model-a')).toBeInTheDocument()
    expect(within(table).getByText('llm-a')).toBeInTheDocument()
    expect(within(table).getByText('idle')).toBeInTheDocument()
    expect(within(table).getByText('sklearn')).toBeInTheDocument()
    expect(within(table).getByText('hf://demo/llm')).toBeInTheDocument()
    expect(within(table).getByText('1/1')).toBeInTheDocument()
    expect(within(table).getByText('0/0')).toBeInTheDocument()

    const summary = screen.getByRole('region', { name: 'Model and resource summary' })
    expect(within(summary).getByText('3')).toBeInTheDocument()
    expect(within(summary).getByText('2 ready')).toBeInTheDocument()
    expect(within(summary).getByText('1 not ready')).toBeInTheDocument()
    expect(within(summary).getByText('3 cores')).toBeInTheDocument()
    expect(within(summary).getByText('6 GiB')).toBeInTheDocument()
    expect(within(summary).getByText('nvidia.com/gpu')).toBeInTheDocument()
    expect(within(summary).getByText('1 / 2')).toBeInTheDocument()

    expect(screen.getByText('3 cores of 8 cores · 5 cores free')).toBeInTheDocument()
    expect(screen.getByText('6 GiB of 16 GiB · 10 GiB free')).toBeInTheDocument()
    expect(screen.getByText('1 of 2 · 1 free')).toBeInTheDocument()

    const namespaces = screen.getByRole('table', { name: 'Allocations by namespace' })
    expect(within(namespaces).getByText('team-a')).toBeInTheDocument()
    expect(within(namespaces).getByText('team-b')).toBeInTheDocument()
    const quotas = screen.getByRole('table', { name: 'Resource quotas' })
    expect(within(quotas).getByText('alloc-quota')).toBeInTheDocument()
    expect(within(quotas).getByText('requests.cpu: 3 / 8')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Search'), 'llm')
    expect(within(table).getByText('llm-a')).toBeInTheDocument()
    expect(within(table).queryByText('model-a')).not.toBeInTheDocument()

    await user.clear(screen.getByLabelText('Search'))
    await user.selectOptions(screen.getByLabelText('Namespace'), 'team-b')
    expect(within(table).getByText('llm-a')).toBeInTheDocument()
    expect(within(table).queryByText('idle')).not.toBeInTheDocument()

    await expectNoA11yViolations(screen.getByRole('main'))
  })

  it('shows estimates and the permission hint when allocations are forbidden', async () => {
    mockApi({ allocationsStatus: 403 })
    await renderModelsPage()

    expect(await screen.findByText('Showing estimated resource requests')).toBeInTheDocument()
    expect(screen.getByText(/permission to list pods and nodes in the cluster/)).toBeInTheDocument()
    expect(screen.getAllByText('Estimated').length).toBeGreaterThan(0)

    const summary = screen.getByRole('region', { name: 'Model and resource summary' })
    // model-a: 2 replicas x (500m, 1Gi, 1 gpu) = 1000m, 2Gi, 2 gpu
    // llm-a: 2 replicas x 1 cpu = 2000m
    expect(within(summary).getByText('3 cores')).toBeInTheDocument()
    expect(within(summary).getByText('2 GiB')).toBeInTheDocument()
    expect(within(summary).getByText('2')).toBeInTheDocument()

    const estimatedNamespaces = screen.getByRole('table', {
      name: 'Estimated requests by namespace',
    })
    expect(within(estimatedNamespaces).getByText('team-a')).toBeInTheDocument()
    expect(within(estimatedNamespaces).getByText('nvidia.com/gpu: 2')).toBeInTheDocument()

    const table = screen.getByRole('table', { name: 'Deployed models' })
    expect(within(table).getAllByText('—').length).toBeGreaterThan(0)
    await waitFor(() => expect(within(table).getByText('model-a')).toBeInTheDocument())
  })
})
