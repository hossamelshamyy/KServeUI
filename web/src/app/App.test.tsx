// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'

const uiConfig = {
  uiVersion: '0.21.0',
  kserveVersion: 'v0.21.0',
  prometheusConfigured: false,
  playgroundTargetConfigured: false,
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('App', () => {
  it('shows the token sign-in page when no token is stored', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.endsWith('/api/v1/config')) {
        return new Response(JSON.stringify(uiConfig), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({ kind: 'Status', status: 'Failure', message: 'not found', code: 404 }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      )
    })

    render(<App />)

    expect(await screen.findByRole('heading', { level: 1, name: 'KServe UI' })).toBeInTheDocument()
    expect(screen.getByLabelText('Kubernetes token')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'KServe UI logo' })).toBeInTheDocument()
    expect(await screen.findByText(/targets KServe v0\.21\.0/)).toBeInTheDocument()
  })
})
