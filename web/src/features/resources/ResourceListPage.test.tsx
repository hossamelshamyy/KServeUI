// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { routeTree } from '@/app/router'
import { TooltipProvider } from '@/design-system/ui/tooltip'
import { AuthProvider } from '@/features/auth/AuthContext'
import { NamespaceProvider } from '@/features/namespaces/NamespaceContext'

const token = 'first-login-token'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockApi() {
  const verifyUrls: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const url = raw.split('?')[0]
    const method = (init?.method ?? 'GET').toUpperCase()
    if (url.endsWith('/api/v1/config')) {
      return json({
        uiVersion: '0.21.0-ui.3',
        kserveVersion: 'v0.21.0',
        prometheusConfigured: false,
        playgroundTargetConfigured: false,
      })
    }
    if (url.endsWith('/api/v1/auth/verify')) {
      verifyUrls.push(raw)
      const namespace = new URL(raw, 'http://localhost').searchParams.get('namespace')
      const rules =
        namespace === 'team-a'
          ? [
              {
                verbs: ['list', 'get', 'create'],
                apiGroups: ['serving.kserve.io'],
                resources: ['inferenceservices'],
              },
            ]
          : []
      return json({
        user: { username: `user-${namespace ?? 'default'}`, uid: 'u1', groups: [] },
        resourceRules: rules,
        nonResourceRules: [],
      })
    }
    if (url.endsWith('/api/v1/version')) {
      return json({
        uiVersion: '0.21.0-ui.3',
        kserveVersion: 'v0.21.0',
        kubernetesVersion: 'v1.34.0',
      })
    }
    if (url.endsWith('/api/v1/catalog')) {
      return json({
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
      })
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
      return json({ items: [{ metadata: { name: 'team-a' } }] })
    }
    if (url.endsWith('/api/v1/resources/serving.kserve.io/v1beta1/inferenceservices')) {
      return json({ items: [] })
    }
    if (url.endsWith('/api/v1/watch') && method === 'GET') {
      return new Response('', { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
    }
    return json(
      { kind: 'Status', status: 'Failure', message: `not found: ${method} ${url}`, code: 404 },
      404,
    )
  })
  return { verifyUrls }
}

function renderApp() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  })
  const testRouter = createRouter({
    routeTree,
    history: createMemoryHistory({
      initialEntries: ['/login?next=%2Fk%2Fserving.kserve.io%2Fv1beta1%2Finferenceservices'],
    }),
  })
  return render(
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
}

beforeEach(() => {
  window.localStorage.setItem('kserve-ui.namespace', 'team-a')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('first login permissions', () => {
  it('verifies rules for the selected namespace and enables Create without a reload', async () => {
    const { verifyUrls } = mockApi()
    renderApp()
    const user = userEvent.setup()

    await screen.findByRole('heading', { level: 1, name: 'KServe UI' })
    await user.type(screen.getByLabelText('Kubernetes token'), token)
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    await screen.findByRole('heading', { level: 1, name: 'InferenceService' })
    expect(screen.getByText('Serves a model.')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Create InferenceService' })).toBeInTheDocument(),
    )
    expect(verifyUrls.length).toBeGreaterThan(0)
    expect(
      verifyUrls.some(
        (url) => url.includes('/api/v1/auth/verify') && url.includes('namespace=team-a'),
      ),
    ).toBe(true)
  })
})
