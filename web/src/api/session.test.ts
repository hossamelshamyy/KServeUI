// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import {
  getToken,
  getTokenStorage,
  REMEMBERED_TOKEN_KEY,
  resetTokenCache,
  setToken,
  SESSION_TOKEN_KEY,
} from './session'

describe('token storage', () => {
  it('keeps the token in this tab by default', () => {
    setToken('tab-token')
    expect(getToken()).toBe('tab-token')
    expect(getTokenStorage()).toBe('session')
    expect(window.sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('tab-token')
    expect(window.localStorage.getItem(REMEMBERED_TOKEN_KEY)).toBeNull()
  })

  it('keeps the token on the device when remembered', () => {
    setToken('device-token', true)
    expect(getToken()).toBe('device-token')
    expect(getTokenStorage()).toBe('device')
    expect(window.localStorage.getItem(REMEMBERED_TOKEN_KEY)).toBe('device-token')
    expect(window.sessionStorage.getItem(SESSION_TOKEN_KEY)).toBeNull()
  })

  it('moves the token between stores without leaving a copy behind', () => {
    setToken('first', true)
    setToken('second', false)
    expect(window.localStorage.getItem(REMEMBERED_TOKEN_KEY)).toBeNull()
    expect(window.sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('second')
    resetTokenCache()
    expect(getToken()).toBe('second')

    setToken('third', true)
    expect(window.sessionStorage.getItem(SESSION_TOKEN_KEY)).toBeNull()
    expect(window.localStorage.getItem(REMEMBERED_TOKEN_KEY)).toBe('third')
  })

  it('reads a remembered token first after a page load and clears both on sign-out', () => {
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, 'tab')
    window.localStorage.setItem(REMEMBERED_TOKEN_KEY, 'remembered')
    resetTokenCache()
    expect(getToken()).toBe('remembered')
    expect(getTokenStorage()).toBe('device')

    setToken(null)
    expect(getToken()).toBeNull()
    expect(getTokenStorage()).toBeNull()
    expect(window.localStorage.getItem(REMEMBERED_TOKEN_KEY)).toBeNull()
    expect(window.sessionStorage.getItem(SESSION_TOKEN_KEY)).toBeNull()
  })
})
