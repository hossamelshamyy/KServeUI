// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

/**
 * Browser storage for the Kubernetes token. When "Keep me signed in on this
 * device" is checked the token is kept in local storage so every tab and a
 * reopened browser share it; otherwise it lives in this tab's session storage.
 * It is never sent anywhere but the same-origin backend.
 */

export const SESSION_TOKEN_KEY = 'kserve-ui.token'
export const REMEMBERED_TOKEN_KEY = 'kserve-ui.token.remembered'

export type TokenStorage = 'device' | 'session'

let cachedToken: string | null | undefined

function readRemembered(): string | null {
  try {
    const value = window.localStorage.getItem(REMEMBERED_TOKEN_KEY)
    return value && value !== '' ? value : null
  } catch {
    return null
  }
}

function readSession(): string | null {
  try {
    const value = window.sessionStorage.getItem(SESSION_TOKEN_KEY)
    return value && value !== '' ? value : null
  } catch {
    return null
  }
}

export function getToken(): string | null {
  if (cachedToken !== undefined) {
    return cachedToken
  }
  cachedToken = readRemembered() ?? readSession()
  return cachedToken
}

/**
 * Stores the token in local storage when remember is true, otherwise in this
 * tab's session storage. Passing null signs out and clears both stores.
 */
export function setToken(token: string | null, remember = false): void {
  cachedToken = token && token !== '' ? token : null
  const stored = cachedToken
  try {
    if (!stored) {
      window.localStorage.removeItem(REMEMBERED_TOKEN_KEY)
    } else if (remember) {
      window.localStorage.setItem(REMEMBERED_TOKEN_KEY, stored)
    } else {
      window.localStorage.removeItem(REMEMBERED_TOKEN_KEY)
    }
  } catch {
    // Local storage can be unavailable (private mode); the in-memory copy still works.
  }
  try {
    if (!stored || remember) {
      window.sessionStorage.removeItem(SESSION_TOKEN_KEY)
    } else {
      window.sessionStorage.setItem(SESSION_TOKEN_KEY, stored)
    }
  } catch {
    // Session storage can be unavailable (private mode); the in-memory copy still works.
  }
}

/** Where the current token is stored, or null when there is no token. */
export function getTokenStorage(): TokenStorage | null {
  if (readRemembered()) {
    return 'device'
  }
  if (readSession()) {
    return 'session'
  }
  return null
}

/** Only for tests and cross-tab synchronisation. */
export function resetTokenCache(): void {
  cachedToken = undefined
}
