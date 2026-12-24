// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { REMEMBERED_TOKEN_KEY, resetTokenCache, SESSION_TOKEN_KEY } from '@/api/session'
import { AuthProvider, useAuth } from './AuthContext'

function Probe() {
  const auth = useAuth()
  return (
    <div>
      <span data-testid="status">{auth.status}</span>
      <span data-testid="user">{auth.username}</span>
      <span data-testid="notice">{auth.notice ?? ''}</span>
    </div>
  )
}

function tokenFromInit(init: RequestInit | undefined): string {
  const headers = new Headers(init?.headers as HeadersInit | undefined)
  return (headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
}

function mockVerify() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.endsWith('/api/v1/auth/verify')) {
      const token = tokenFromInit(init)
      if (token === 'bad-token') {
        return new Response(
          JSON.stringify({
            kind: 'Status',
            status: 'Failure',
            message: 'Unauthorized',
            code: 401,
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          user: { username: `user-${token}`, uid: `uid-${token}`, groups: ['dev'] },
          resourceRules: [],
          nonResourceRules: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return new Response(
      JSON.stringify({ kind: 'Status', status: 'Failure', message: 'not found', code: 404 }),
      { status: 404, headers: { 'Content-Type': 'application/json' } },
    )
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('AuthProvider', () => {
  it('restores a remembered token on load and verifies it', async () => {
    mockVerify()
    window.localStorage.setItem(REMEMBERED_TOKEN_KEY, 'remembered-token')
    resetTokenCache()
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
    expect(screen.getByTestId('status')).toHaveTextContent('loading')
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'))
    expect(screen.getByTestId('user')).toHaveTextContent('user-remembered-token')
  })

  it('switches to signed in when another tab stores a remembered token', async () => {
    mockVerify()
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
    expect(screen.getByTestId('status')).toHaveTextContent('anonymous')

    window.localStorage.setItem(REMEMBERED_TOKEN_KEY, 'from-other-tab')
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: REMEMBERED_TOKEN_KEY,
          oldValue: null,
          newValue: 'from-other-tab',
        }),
      )
    })
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'))
    expect(screen.getByTestId('user')).toHaveTextContent('user-from-other-tab')
  })

  it('signs out every tab when another tab removes the remembered token', async () => {
    mockVerify()
    window.localStorage.setItem(REMEMBERED_TOKEN_KEY, 'remembered-token')
    resetTokenCache()
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'))

    // A tab with a per-tab token is signed out too.
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, 'tab-token')
    window.localStorage.removeItem(REMEMBERED_TOKEN_KEY)
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: REMEMBERED_TOKEN_KEY,
          oldValue: 'remembered-token',
          newValue: null,
        }),
      )
    })
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'))
    expect(screen.getByTestId('user')).toHaveTextContent('')
    expect(window.sessionStorage.getItem(SESSION_TOKEN_KEY)).toBeNull()
    expect(window.localStorage.getItem(REMEMBERED_TOKEN_KEY)).toBeNull()
  })

  it('explains when a saved token has expired or was rejected', async () => {
    mockVerify()
    window.localStorage.setItem(REMEMBERED_TOKEN_KEY, 'bad-token')
    resetTokenCache()
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'))
    expect(screen.getByTestId('notice')).toHaveTextContent(/rejected or has expired/)
    expect(window.localStorage.getItem(REMEMBERED_TOKEN_KEY)).toBeNull()
    expect(window.sessionStorage.getItem(SESSION_TOKEN_KEY)).toBeNull()
  })
})
