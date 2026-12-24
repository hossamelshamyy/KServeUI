// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { AlertCircle, Lock } from 'lucide-react'

import { ApiError, errorMessage } from '@/api/errors'
import { Alert } from '@/design-system/ui/alert'
import { Button } from '@/design-system/ui/button'

interface QueryErrorProps {
  error: unknown
  /** What could not be loaded, for example "InferenceServices". */
  subject?: string
  onRetry?: () => void
}

/** A consistent error view for failed API requests. */
export function QueryError({ error, subject, onRetry }: QueryErrorProps) {
  const apiError = error instanceof ApiError ? error : undefined
  const forbidden = apiError?.isForbidden === true
  const title = forbidden
    ? 'Permission denied'
    : subject
      ? `Could not load ${subject}`
      : 'Request failed'
  return (
    <Alert variant="danger">
      {forbidden ? (
        <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      ) : (
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-semibold">{title}</p>
        <p className="break-words text-neutral-dark">{errorMessage(error)}</p>
        {forbidden && (
          <p className="text-xs text-neutral-dark">
            Your Kubernetes user needs list permission on this resource in the selected namespace.
          </p>
        )}
        {onRetry && (
          <div>
            <Button variant="outline" size="sm" className="mt-1" onClick={onRetry}>
              Try again
            </Button>
          </div>
        )}
      </div>
    </Alert>
  )
}
