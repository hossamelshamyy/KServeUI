// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { api } from '@/api/client'
import { ApiError, errorMessage } from '@/api/errors'
import {
  getToken,
  REMEMBERED_TOKEN_KEY,
  resetTokenCache,
  setToken as storeToken,
} from '@/api/session'
import type { NonResourceRule, ResourceRule, Verification } from '@/api/types'

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated'
export type RulesStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface AuthContextValue {
  status: AuthStatus
  username: string
  groups: string[]
  resourceRules: ResourceRule[]
  nonResourceRules: NonResourceRule[]
  /** The namespace the current rules were computed for. */
  rulesNamespace: string
  /** Whether the permission rules are idle, loading, ready or failed. */
  rulesStatus: RulesStatus
  /** Explains a saved token that the cluster rejected, shown on the login page. */
  notice: string | null
  login: (token: string, remember?: boolean, namespace?: string) => Promise<void>
  logout: () => void
  refreshRules: (namespace: string) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

const RESTORE_FAILED_NOTICE =
  'Your saved Kubernetes token was rejected or has expired. Sign in with a new token.'

async function verifyToken(namespace?: string): Promise<Verification> {
  return api.post<Verification>(
    '/auth/verify',
    undefined,
    namespace ? { params: { namespace } } : undefined,
  )
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() => (getToken() ? 'loading' : 'anonymous'))
  const [verification, setVerification] = useState<Verification | null>(null)
  const [rulesNamespace, setRulesNamespace] = useState('default')
  const [rulesStatus, setRulesStatus] = useState<RulesStatus>('idle')
  const [notice, setNotice] = useState<string | null>(null)
  const rulesGeneration = useRef(0)

  // Restore the session from browser storage on page load.
  useEffect(() => {
    if (!getToken()) {
      return
    }
    let cancelled = false
    const generation = ++rulesGeneration.current
    setRulesStatus('loading')
    void (async () => {
      try {
        const result = await verifyToken()
        if (cancelled || generation !== rulesGeneration.current) {
          return
        }
        setVerification(result)
        setNotice(null)
        setRulesNamespace('default')
        setRulesStatus('ready')
        setStatus('authenticated')
      } catch {
        if (cancelled || generation !== rulesGeneration.current) {
          return
        }
        storeToken(null)
        setVerification(null)
        setRulesStatus('error')
        setNotice(RESTORE_FAILED_NOTICE)
        setStatus('anonymous')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Other tabs share the remembered token through local storage. Keep this
  // tab in sync when another tab signs in, changes user or signs out.
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== REMEMBERED_TOKEN_KEY) {
        return
      }
      resetTokenCache()
      if (event.key === REMEMBERED_TOKEN_KEY && event.newValue === null) {
        // Signed out in another tab: sign out everywhere, including tabs that
        // held a per-tab token.
        storeToken(null)
        rulesGeneration.current += 1
        setVerification(null)
        setRulesStatus('idle')
        setNotice(null)
        setStatus('anonymous')
        return
      }
      const token = getToken()
      if (!token) {
        rulesGeneration.current += 1
        setVerification(null)
        setRulesStatus('idle')
        setNotice(null)
        setStatus('anonymous')
        return
      }
      const generation = ++rulesGeneration.current
      setRulesStatus('loading')
      setStatus('loading')
      void (async () => {
        try {
          const result = await verifyToken()
          if (generation !== rulesGeneration.current || !getToken()) {
            return
          }
          setVerification(result)
          setNotice(null)
          setRulesNamespace('default')
          setRulesStatus('ready')
          setStatus('authenticated')
        } catch {
          if (generation !== rulesGeneration.current) {
            return
          }
          storeToken(null)
          setVerification(null)
          setRulesStatus('error')
          setNotice(RESTORE_FAILED_NOTICE)
          setStatus('anonymous')
        }
      })()
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [])

  const login = useCallback(async (token: string, remember = true, namespace?: string) => {
    const trimmed = token.trim()
    if (trimmed === '') {
      throw new Error('Enter a Kubernetes token to continue.')
    }
    const target = namespace?.trim() || 'default'
    rulesGeneration.current += 1
    setNotice(null)
    setRulesStatus('loading')
    storeToken(trimmed, remember)
    try {
      const result = await verifyToken(target)
      setVerification(result)
      setRulesNamespace(target)
      setRulesStatus('ready')
      setStatus('authenticated')
    } catch (error) {
      storeToken(null)
      setVerification(null)
      setRulesStatus('error')
      setStatus('anonymous')
      if (error instanceof ApiError) {
        throw error
      }
      throw new Error(errorMessage(error))
    }
  }, [])

  const logout = useCallback(() => {
    rulesGeneration.current += 1
    storeToken(null)
    setVerification(null)
    setRulesStatus('idle')
    setNotice(null)
    setStatus('anonymous')
  }, [])

  const refreshRules = useCallback(async (namespace: string) => {
    const target = namespace.trim() === '' ? 'default' : namespace.trim()
    const generation = ++rulesGeneration.current
    setRulesStatus('loading')
    try {
      const result = await verifyToken(target)
      if (generation !== rulesGeneration.current || !getToken()) {
        return
      }
      setVerification((previous) =>
        previous
          ? {
              ...previous,
              resourceRules: result.resourceRules,
              nonResourceRules: result.nonResourceRules,
            }
          : previous,
      )
      setRulesNamespace(target)
      setRulesStatus('ready')
    } catch {
      if (generation === rulesGeneration.current) {
        setRulesStatus('error')
      }
    }
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      username: verification?.user.username ?? '',
      groups: verification?.user.groups ?? [],
      resourceRules: verification?.resourceRules ?? [],
      nonResourceRules: verification?.nonResourceRules ?? [],
      rulesNamespace,
      rulesStatus,
      notice,
      login,
      logout,
      refreshRules,
    }),
    [status, verification, rulesNamespace, rulesStatus, notice, login, logout, refreshRules],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider')
  }
  return context
}
