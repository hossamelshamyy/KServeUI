// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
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

function mockApi(options: { allowCreate?: boolean } = {}) {
  const calls: { method: string; url: string; body?: unknown }[] = []
  let stored: Record<string, unknown> | null = null
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const url = raw.split('?')[0]
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, url, body })
    if (url.endsWith('/api/v1/auth/verify')) {
      return json({
        user: { username: 'admin', uid: 'u1', groups: [] },
        resourceRules:
          options.allowCreate === false
            ? []
            : [
                {
                  verbs: ['create', 'get', 'list'],
                  apiGroups: ['example.com'],
                  resources: ['widgets'],
                },
              ],
        nonResourceRules: [],
      })
    }
    if (url.endsWith('/api/v1/version')) {
      return json({ uiVersion: '0.21.0', kserveVersion: 'v0.21.0', kubernetesVersion: 'v1.34.0' })
    }
    if (url.endsWith('/api/v1/catalog')) {
      return json({ kserveVersion: 'v0.21.0', sourceCommit: 'abc', sections: [] })
    }
    if (url.endsWith('/api/v1/discovery')) {
      return json({
        resources: [
          {
            group: 'example.com',
            version: 'v1',
            resource: 'widgets',
            kind: 'Widget',
            namespaced: true,
            verbs: ['get', 'list', 'create', 'update'],
          },
        ],
      })
    }
    if (url.endsWith('/api/v1/cluster/crds')) {
      return json({
        crds: [
          {
            group: 'example.com',
            kind: 'Widget',
            plural: 'widgets',
            scope: 'Namespaced',
            versions: ['v1'],
            preferredVersion: 'v1',
            storageVersion: 'v1',
          },
        ],
      })
    }
    if (url.endsWith('/api/v1/validate')) {
      return json({ valid: true, object: body?.object })
    }
    if (url === '/api/v1/resources/example.com/v1/widgets' && method === 'POST') {
      stored = body
      return json(stored, 201)
    }
    if (url === '/api/v1/resources/example.com/v1/widgets/default/demo' && method === 'GET') {
      return stored
        ? json(stored)
        : json({ kind: 'Status', status: 'Failure', message: 'not found', code: 404 }, 404)
    }
    if (url === '/api/v1/namespaces') {
      return json({ items: [{ metadata: { name: 'default' } }] })
    }
    return json(
      { kind: 'Status', status: 'Failure', message: `not found: ${method} ${url}`, code: 404 },
      404,
    )
  })
  return { calls }
}

async function renderCreate() {
  setToken('test-token')
  window.localStorage.setItem('kserve-ui.namespace', 'default')
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  })
  const testRouter = createRouter({
    routeTree,
    history: createMemoryHistory({
      initialEntries: ['/k/example.com/v1/widgets/new'],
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
  await screen.findByRole('heading', { level: 1, name: 'Create Widget' })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('GenericResourceForm', () => {
  it('creates a non-catalog CRD through YAML with dry-run validation', async () => {
    const { calls } = mockApi()
    const user = userEvent.setup()
    await renderCreate()

    expect(screen.getByText('YAML only')).toBeInTheDocument()
    const yamlInput = screen.getByLabelText('YAML')
    const yaml = [
      'apiVersion: example.com/v1',
      'kind: Widget',
      'metadata:',
      '  name: demo',
      '  namespace: default',
      'spec:',
      '  size: 2',
      '',
    ].join('\n')
    await user.clear(yamlInput)
    await user.click(yamlInput)
    await user.paste(yaml)
    await user.click(screen.getByRole('button', { name: 'Validate' }))
    expect(
      await screen.findByText(/passed client and server-side dry-run validation/),
    ).toBeInTheDocument()
    expect(calls.some((call) => call.url === '/api/v1/validate')).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Create Widget' }))
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === 'POST' && call.url === '/api/v1/resources/example.com/v1/widgets',
        ),
      ).toBe(true),
    )
    const createCall = calls.find(
      (call) => call.method === 'POST' && call.url === '/api/v1/resources/example.com/v1/widgets',
    )
    expect(createCall?.body).toMatchObject({
      apiVersion: 'example.com/v1',
      kind: 'Widget',
      metadata: { name: 'demo', namespace: 'default' },
      spec: { size: 2 },
    })
  })

  it('explains missing permissions instead of allowing saves', async () => {
    mockApi({ allowCreate: false })
    await renderCreate()
    expect(
      await screen.findByText(/needs the "create" verb on example.com\/widgets/),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create Widget' })).toBeDisabled()
  })
})
