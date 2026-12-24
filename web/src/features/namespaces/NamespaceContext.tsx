// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

import { useAuth } from '@/features/auth/AuthContext'

const STORAGE_KEY = 'kserve-ui.namespace'
const ALL_NAMESPACES = ''

interface NamespaceContextValue {
  /** The selected namespace, or "" for all namespaces. */
  namespace: string
  setNamespace: (namespace: string) => void
}

const NamespaceContext = createContext<NamespaceContextValue | null>(null)

function storedNamespace(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? ALL_NAMESPACES
  } catch {
    return ALL_NAMESPACES
  }
}

export function NamespaceProvider({ children }: { children: ReactNode }) {
  const [namespace, setNamespaceState] = useState<string>(storedNamespace)
  const { status, refreshRules } = useAuth()

  const setNamespace = useCallback((next: string) => {
    const cleaned = next.trim()
    setNamespaceState(cleaned)
    try {
      window.localStorage.setItem(STORAGE_KEY, cleaned)
    } catch {
      // Storage may be unavailable; the in-memory selection still works.
    }
  }, [])

  // Permission rules are namespace-specific. Refresh them when the login
  // state or the selected namespace changes.
  useEffect(() => {
    if (status === 'authenticated') {
      void refreshRules(namespace)
    }
  }, [status, namespace, refreshRules])

  const value = useMemo(() => ({ namespace, setNamespace }), [namespace, setNamespace])
  return <NamespaceContext.Provider value={value}>{children}</NamespaceContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useNamespace(): NamespaceContextValue {
  const context = useContext(NamespaceContext)
  if (!context) {
    throw new Error('useNamespace must be used inside NamespaceProvider')
  }
  return context
}
