// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setToken } from '@/api/session'
import { routeTree } from '@/app/router'
import { TooltipProvider } from '@/design-system/ui/tooltip'
import { AuthProvider } from '@/features/auth/AuthContext'
import { NamespaceProvider } from '@/features/namespaces/NamespaceContext'

const schemaPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../schemas/kserve/0.21.0/llminferenceservices.v1alpha2.json',
)
const llmSchema = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as {
  openAPIV3Schema: Record<string, unknown>
}

const originalObject = {
  apiVersion: 'serving.kserve.io/v1alpha2',
  kind: 'LLMInferenceService',
  metadata: {
    name: 'demo',
    namespace: 'llm-demo',
    resourceVersion: '42',
    creationTimestamp: '2026-12-22T00:00:00Z',
  },
  spec: {
    model: { uri: 'hf://demo/model' },
    replicas: 1,
    baseRefs: [{ name: 'config-llm-decode-template' }],
    template: { containers: [{ name: 'main', image: 'cpu-compatible:v1' }] },
  },
  status: { conditions: [{ type: 'Ready', status: 'True' }] },
}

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

interface RecordedRequest {
  url: string
  method: string
  body?: unknown
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockApi(options: { migrationWarnings?: string[] } = {}) {
  const requests: RecordedRequest[] = []
  const migrationWarnings = options.migrationWarnings ?? [
    'could not delete Deployment "demo-kserve": forbidden',
  ]
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const url = raw.split('?')[0]
    const method = (init?.method ?? 'GET').toUpperCase()
    let body: unknown
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    }
    requests.push({ url, method, body })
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
    if (url.endsWith('/api/v1/schemas/serving.kserve.io/v1alpha2/LLMInferenceService')) {
      return json(llmSchema)
    }
    if (url.endsWith('/api/v1/resources/core/v1/namespaces')) {
      return json({ items: [{ metadata: { name: 'llm-demo' } }] })
    }
    if (url.endsWith('/api/v1/cluster/placement')) {
      return json({
        nodes: [
          {
            name: 'node-a',
            labels: { 'example.com/zone': 'zone-a' },
            taints: [],
            cpu: 4000,
            memory: 8 * 1024 ** 3,
          },
        ],
        labels: [{ key: 'example.com/zone', values: [{ value: 'zone-a', nodes: ['node-a'] }] }],
        taints: [],
      })
    }
    if (url.endsWith('/api/v1/cluster/capacity')) {
      return json({
        resources: [],
        dra: { groupVersion: 'resource.k8s.io/v1', deviceClasses: [] },
      })
    }
    if (
      url.endsWith(
        '/api/v1/resources/serving.kserve.io/v1alpha2/llminferenceservices/llm-demo/demo',
      )
    ) {
      return json(originalObject)
    }
    if (url.endsWith('/api/v1/validate') && method === 'POST') {
      const request = body as { object?: unknown }
      return json({ valid: true, object: request?.object ?? originalObject })
    }
    if (
      url.endsWith('/api/v1/owned/serving.kserve.io/v1alpha2/llminferenceservices/llm-demo/demo')
    ) {
      return json({
        namespace: 'llm-demo',
        items: [
          {
            group: 'apps',
            version: 'v1',
            resource: 'deployments',
            kind: 'Deployment',
            namespace: 'llm-demo',
            name: 'demo-kserve',
            object: {},
          },
        ],
      })
    }
    if (
      url.endsWith(
        '/api/v1/resources/serving.kserve.io/v1alpha2/llminferenceservices/llm-demo/demo/recreate-workloads',
      ) &&
      method === 'POST'
    ) {
      const request = body as { object?: unknown }
      return json(
        {
          object: request?.object ?? originalObject,
          deleted: [],
          warnings: migrationWarnings,
        },
        200,
      )
    }
    return json(
      { kind: 'Status', status: 'Failure', message: `not found: ${method} ${url}`, code: 404 },
      404,
    )
  })
  return { fetchMock, requests }
}

async function renderEditPage() {
  setToken('test-token')
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  })
  const testRouter = createRouter({
    routeTree,
    history: createMemoryHistory({
      initialEntries: ['/k/serving.kserve.io/v1alpha2/llminferenceservices/n/llm-demo/demo/edit'],
    }),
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
  await screen.findByRole('heading', { level: 1, name: 'Edit LLMInferenceService' })
  return { view, testRouter }
}

beforeEach(() => {
  vi.restoreAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ResourceFormPage topology transitions', () => {
  it('warns, blocks plain save and recreates workloads through the migration endpoint', async () => {
    const { requests } = mockApi()
    await renderEditPage()
    const user = userEvent.setup()

    const topology = await screen.findByLabelText('Workload topology')
    expect(topology).toHaveValue('single')
    expect(screen.queryByLabelText('Prefill pod template')).not.toBeInTheDocument()

    await user.selectOptions(topology, 'pd')
    expect(screen.getByLabelText('Prefill pod template')).toBeInTheDocument()
    expect(screen.getByText('This edit changes controller-owned workloads')).toBeInTheDocument()
    expect(screen.getByText(/Single-node → Prefill\/Decode disaggregated/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Validate and save' }))
    await screen.findByText('Review and save')
    expect(screen.getByRole('button', { name: 'Clone as new service' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recreate workloads and apply' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Recreate workloads and apply' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('Deployment demo-kserve')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Recreate workloads and apply' }))

    expect(
      await screen.findByText('Resource updated, but some workloads need attention'),
    ).toBeInTheDocument()
    expect(screen.getByText(/could not delete Deployment "demo-kserve"/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open demo' })).toBeInTheDocument()

    const migration = requests.find((request) => request.url.endsWith('/recreate-workloads'))
    expect(migration?.method).toBe('POST')
    const migrationBody = migration?.body as {
      object?: { spec?: { prefill?: unknown } }
      workloads?: { name: string; resource: string }[]
    }
    expect(migrationBody.object?.spec?.prefill).toEqual({})
    expect(migrationBody.workloads).toEqual([
      { group: 'apps', version: 'v1', resource: 'deployments', name: 'demo-kserve' },
    ])
    expect(requests.some((request) => request.method === 'PUT')).toBe(false)
  })

  it('clones the edited topology into a new service instead of saving the original', async () => {
    mockApi()
    await renderEditPage()
    const user = userEvent.setup()

    await user.selectOptions(await screen.findByLabelText('Workload topology'), 'pd')
    await user.click(screen.getByRole('button', { name: 'Validate and save' }))
    await screen.findByText('Review and save')
    await user.click(screen.getByRole('button', { name: 'Clone as new service' }))

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { level: 1, name: 'Clone LLMInferenceService' }),
      ).toBeInTheDocument(),
    )
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue('demo-copy'),
    )
    // The clone opens on the basics wizard step; walk to the workload step.
    for (let step = 0; step < 3; step += 1) {
      await user.click(screen.getByRole('button', { name: 'Next' }))
    }
    await waitFor(() => expect(screen.getByLabelText('Workload topology')).toHaveValue('pd'))
    expect(screen.getByLabelText('Prefill pod template')).toBeInTheDocument()
  })
})
