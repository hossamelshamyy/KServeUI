// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { useNavigate, useSearch } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'

import { errorMessage } from '@/api/errors'
import type { UiConfig } from '@/api/types'
import { BrandMark } from '@/design-system/BrandMark'
import { Alert } from '@/design-system/ui/alert'
import { Button } from '@/design-system/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/design-system/ui/card'
import { Label, Textarea } from '@/design-system/ui/input'
import { useUiConfig } from '@/api/hooks'
import { useNamespace } from '@/features/namespaces/NamespaceContext'
import { useAuth } from './AuthContext'

interface LoginFormProps {
  onSubmit: (token: string, remember: boolean) => void | Promise<void>
  error?: string | null
  loading?: boolean
  config?: UiConfig
}

/** Presentational login form, separated so it can be tested and reused. */
export function LoginForm({ onSubmit, error, loading = false, config }: LoginFormProps) {
  const [token, setToken] = useState('')
  const [remember, setRemember] = useState(true)
  const [localError, setLocalError] = useState<string | null>(null)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (token.trim() === '') {
      setLocalError('Enter a Kubernetes token to continue.')
      return
    }
    setLocalError(null)
    void onSubmit(token.trim(), remember)
  }

  const shownError = localError ?? error ?? null

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10 font-sans text-foreground">
      <main className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <BrandMark className="h-10" />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">KServe UI</h1>
            <p className="text-sm text-neutral-dark">Sign in with a Kubernetes token</p>
          </div>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Connect to your cluster</CardTitle>
            <CardDescription>
              Paste a service account or user token. The UI acts as you, so you can only see and
              change what your Kubernetes permissions allow.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="token">Kubernetes token</Label>
                <Textarea
                  id="token"
                  name="token"
                  rows={4}
                  spellCheck={false}
                  autoComplete="off"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="eyJhbGciOiJSUzI1NiIsImtpZCI6..."
                  aria-invalid={shownError ? true : undefined}
                  aria-describedby="token-help"
                />
                <p id="token-help" className="text-xs text-neutral-dark">
                  The token is sent only to the same-origin backend with each request. It is never
                  stored on the server.
                </p>
              </div>
              <div className="flex items-start gap-2">
                <input
                  id="remember-session"
                  type="checkbox"
                  className="mt-0.5 size-4 accent-primary"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                  aria-describedby="remember-help"
                />
                <div className="flex flex-col gap-1">
                  <Label htmlFor="remember-session" className="text-sm font-semibold">
                    Keep me signed in on this device
                  </Label>
                  <p id="remember-help" className="text-xs text-neutral-dark">
                    {remember
                      ? 'The token is saved in this browser and shared with new tabs and after reopening the browser, until you sign out.'
                      : 'The token is kept in this tab only and is cleared when you close it.'}
                  </p>
                </div>
              </div>
              {shownError && (
                <Alert variant="danger" role="alert">
                  {shownError}
                </Alert>
              )}
              <Button type="submit" disabled={loading}>
                {loading ? 'Verifying token…' : 'Sign in'}
              </Button>
            </form>
          </CardContent>
          {config && (
            <CardFooter className="text-xs text-neutral-dark">
              UI {config.uiVersion} · targets KServe {config.kserveVersion}
            </CardFooter>
          )}
        </Card>
      </main>
    </div>
  )
}

export function LoginPage() {
  const auth = useAuth()
  const { namespace } = useNamespace()
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as { next?: string }
  const { data: config } = useUiConfig()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (token: string, remember: boolean) => {
    setLoading(true)
    setError(null)
    try {
      await auth.login(token, remember, namespace)
      const requested = search.next
      const next =
        typeof requested === 'string' && requested.startsWith('/') && !requested.startsWith('//')
          ? requested
          : '/'
      void navigate({ to: next as '/' })
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setLoading(false)
    }
  }

  return (
    <LoginForm
      onSubmit={handleSubmit}
      error={error ?? auth.notice}
      loading={loading}
      config={config}
    />
  )
}
