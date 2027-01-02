// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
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

const inline = {
  apiVersion: 'llm-d.ai/v1alpha1',
  kind: 'EndpointPickerConfig',
  plugins: [{ type: 'token-load-scorer' }],
  schedulingProfiles: [{ name: 'default', plugins: [{ pluginRef: 'token-load-scorer' }] }],
}

function mockApi() {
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
      return json({
        kserveVersion: 'v0.21.0',
        sourceCommit: 'abc',
        sections: [
          {
            id: 'runtimes',
            title: 'Runtimes',
            resources: [
              {
                group: 'serving.kserve.io',
                version: 'v1alpha2',
                kind: 'LLMInferenceServiceConfig',
                resource: 'llminferenceserviceconfigs',
                section: 'runtimes',
                kserve: true,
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
            version: 'v1alpha2',
            resource: 'llminferenceserviceconfigs',
            kind: 'LLMInferenceServiceConfig',
            namespaced: true,
          },
        ],
      })
    }
    if (url.endsWith('/api/v1/resources/serving.kserve.io/v1alpha2/llminferenceserviceconfigs')) {
      return json({
        items: [
          {
            metadata: {
              name: 'shared-epp',
              namespace: 'default',
              labels: { 'kserve-ui/reusable-epp': 'true' },
              creationTimestamp: '2026-12-30T00:00:00Z',
            },
            spec: { router: { scheduler: { config: { inline } } } },
          },
          {
            metadata: {
              name: 'shared-epp-2',
              namespace: 'default',
              creationTimestamp: '2026-12-30T00:00:00Z',
            },
            spec: { router: { scheduler: { config: { inline } } } },
          },
          {
            metadata: { name: 'plain-template', namespace: 'default' },
            spec: { model: { uri: 'hf://demo/model' } },
          },
        ],
      })
    }
    return json({ kind: 'Status', status: 'Failure', message: `not found: ${url}`, code: 404 }, 404)
  })
}

afterEach(() => vi.restoreAllMocks())

describe('EppConfigsPage', () => {
  it('lists reusable EPP configurations and links to create/edit forms', async () => {
    mockApi()
    setToken('test-token')
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    })
    const testRouter = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ['/epps'] }),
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
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Reusable EPP configurations' }),
    ).toBeInTheDocument()
    const table = await screen.findByRole('table', { name: 'Reusable EPP configurations' })
    expect(within(table).getByRole('link', { name: 'shared-epp' })).toBeInTheDocument()
    expect(within(table).getByRole('link', { name: 'shared-epp-2' })).toBeInTheDocument()
    expect(within(table).queryByText('plain-template')).not.toBeInTheDocument()
    expect(within(table).getByText('Reusable EPP')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Create reusable EPP' })).toHaveAttribute(
      'href',
      '/k/serving.kserve.io/v1alpha2/llminferenceserviceconfigs/new?kind=epp',
    )
  })
})
