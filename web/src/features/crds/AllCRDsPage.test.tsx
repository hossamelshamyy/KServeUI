// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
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

function mockApi(crds: unknown[], status = 200) {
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
      return json({ kserveVersion: 'v0.21.0', sourceCommit: 'abc', sections: [] })
    }
    if (url.endsWith('/api/v1/discovery')) {
      return json({ resources: [] })
    }
    if (url.endsWith('/api/v1/cluster/crds')) {
      if (status !== 200) {
        return json(
          { kind: 'Status', status: 'Failure', message: 'forbidden', code: status },
          status,
        )
      }
      return json({ crds })
    }
    return json({ kind: 'Status', status: 'Failure', message: `not found: ${url}`, code: 404 }, 404)
  })
}

async function renderCRDs() {
  setToken('test-token')
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  })
  const testRouter = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/crds'] }),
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
  await screen.findByRole('heading', { level: 1, name: 'All CRDs' })
}

const crds = [
  {
    group: 'serving.kserve.io',
    kind: 'InferenceService',
    plural: 'inferenceservices',
    scope: 'Namespaced',
    versions: ['v1beta1'],
    preferredVersion: 'v1beta1',
    storageVersion: 'v1beta1',
    shortNames: ['isvc'],
  },
  {
    group: 'example.com',
    kind: 'Widget',
    plural: 'widgets',
    scope: 'Namespaced',
    versions: ['v1', 'v1beta1'],
    preferredVersion: 'v1',
    storageVersion: 'v1',
  },
  {
    group: 'example.com',
    kind: 'ClusterThing',
    plural: 'clusterthings',
    scope: 'Cluster',
    versions: ['v1'],
    preferredVersion: 'v1',
    storageVersion: 'v1',
  },
]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('AllCRDsPage', () => {
  it('lists installed CRDs, links to browse them and filters by search and group', async () => {
    mockApi(crds)
    const user = userEvent.setup()
    await renderCRDs()

    const table = await screen.findByRole('table', { name: 'Installed CustomResourceDefinitions' })
    expect(within(table).getByText('InferenceService')).toBeInTheDocument()
    expect(within(table).getByText('Widget')).toBeInTheDocument()
    expect(within(table).getByText('ClusterThing')).toBeInTheDocument()
    const links = within(table).getAllByRole('link', { name: 'Open' })
    expect(
      links.some(
        (link) => link.getAttribute('href') === '/k/serving.kserve.io/v1beta1/inferenceservices',
      ),
    ).toBe(true)

    await user.type(screen.getByLabelText('Search'), 'widget')
    await waitFor(() =>
      expect(within(table).queryByText('InferenceService')).not.toBeInTheDocument(),
    )
    expect(within(table).getByText('Widget')).toBeInTheDocument()
    expect(screen.getByText('Showing 1 of 3 CRDs')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Search'))
    await user.selectOptions(screen.getByLabelText('Scope'), 'Cluster')
    await waitFor(() => expect(within(table).getByText('ClusterThing')).toBeInTheDocument())
    expect(within(table).queryByText('Widget')).not.toBeInTheDocument()
  })

  it('shows a permission error from the API', async () => {
    mockApi([], 403)
    await renderCRDs()
    expect(
      await screen.findByText(/forbidden/i, { selector: 'p, span, h2, h3' }),
    ).toBeInTheDocument()
  })
})
