// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import { ApiError, errorFromResponse, errorMessage } from './errors'

describe('errorFromResponse', () => {
  it('parses a Kubernetes Status error', async () => {
    const response = new Response(
      JSON.stringify({
        kind: 'Status',
        apiVersion: 'v1',
        status: 'Failure',
        message:
          'inferenceservices.serving.kserve.io is forbidden: User "nobody" cannot list resource',
        reason: 'Forbidden',
        code: 403,
        details: { causes: [{ field: 'metadata.name', message: 'is invalid' }] },
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    )
    const error = await errorFromResponse(response)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(403)
    expect(error.reason).toBe('Forbidden')
    expect(error.isForbidden).toBe(true)
    expect(error.message).toContain('is forbidden')
    expect(error.causes).toEqual([
      { field: 'metadata.name', message: 'is invalid', reason: undefined },
    ])
  })

  it('falls back to the status text for non-JSON bodies', async () => {
    const response = new Response('upstream exploded', { status: 502, statusText: 'Bad Gateway' })
    const error = await errorFromResponse(response)

    expect(error.status).toBe(502)
    expect(error.isForbidden).toBe(false)
    expect(errorMessage(error)).toContain('upstream exploded')
  })
})
