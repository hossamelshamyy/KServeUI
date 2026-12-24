// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import type { ApiStatus } from './types'

/** An error returned by the backend or passed through from Kubernetes. */
export class ApiError extends Error {
  readonly status: number
  readonly reason?: string
  readonly body?: unknown

  constructor(status: number, message: string, reason?: string, body?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.reason = reason
    this.body = body
  }

  get isUnauthorized(): boolean {
    return this.status === 401
  }

  get isForbidden(): boolean {
    return this.status === 403
  }

  get isNotFound(): boolean {
    return this.status === 404
  }

  /** Validation issues when the body is a Kubernetes Status with causes. */
  get causes(): { field?: string; message: string; reason?: string }[] {
    if (!isApiStatus(this.body) || !Array.isArray(this.body.details?.causes)) {
      return []
    }
    return (this.body.details?.causes ?? []).map((cause) => ({
      field: cause.field,
      message: cause.message ?? '',
      reason: cause.reason,
    }))
  }
}

/** Returns the error message to show to a user. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

export function isApiStatus(value: unknown): value is ApiStatus & {
  details?: { causes?: { field?: string; message?: string; reason?: string }[] }
} {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { message?: unknown }).message === 'string' &&
    typeof (value as { kind?: unknown }).kind === 'string'
  )
}

/** Builds an ApiError from a non-OK fetch Response. The body is read as JSON when possible. */
export async function errorFromResponse(response: Response): Promise<ApiError> {
  let body: unknown
  let message = `${response.status} ${response.statusText || 'Request failed'}`
  let reason: string | undefined
  try {
    const text = await response.text()
    if (text) {
      try {
        body = JSON.parse(text)
      } catch {
        body = undefined
        message = text.slice(0, 500)
      }
      if (isApiStatus(body)) {
        message = body.message || message
        reason = body.reason
      }
    }
  } catch {
    // The body could not be read; keep the status based message.
  }
  return new ApiError(response.status, message, reason, body)
}
