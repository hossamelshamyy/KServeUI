// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { errorFromResponse } from './errors'
import { getToken } from './session'

export const API_BASE = '/api/v1'

export type QueryParams = Record<string, string | number | boolean | undefined | null>

/** Builds an API URL, skipping empty query values. */
export function buildUrl(path: string, params?: QueryParams): string {
  const search = new URLSearchParams()
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        search.set(key, String(value))
      }
    }
  }
  const query = search.toString()
  return `${API_BASE}${path}${query ? `?${query}` : ''}`
}

export function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...extra }
  const token = getToken()
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

interface RequestOptions {
  body?: unknown
  headers?: Record<string, string>
  params?: QueryParams
  signal?: AbortSignal
}

async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const headers = authHeaders({ Accept: 'application/json', ...options.headers })
  let body: BodyInit | undefined
  if (options.body !== undefined) {
    if (!headers['Content-Type']) {
      headers['Content-Type'] = 'application/json'
    }
    body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body)
  }

  const response = await fetch(buildUrl(path, options.params), {
    method,
    headers,
    body,
    signal: options.signal,
  })
  if (!response.ok) {
    throw await errorFromResponse(response)
  }
  if (response.status === 204) {
    return undefined as T
  }
  const text = await response.text()
  if (!text) {
    return undefined as T
  }
  return JSON.parse(text) as T
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'body'>) =>
    request<T>('GET', path, options),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>) =>
    request<T>('POST', path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>) =>
    request<T>('PUT', path, { ...options, body }),
  patch: <T>(
    path: string,
    body: unknown,
    contentType: string,
    options?: Omit<RequestOptions, 'body'>,
  ) => request<T>('PATCH', path, { ...options, body, headers: { 'Content-Type': contentType } }),
  delete: <T>(path: string, options?: Omit<RequestOptions, 'body'>) =>
    request<T>('DELETE', path, options),
  /**
   * Opens a streaming response (Server-Sent Events or logs) with the auth
   * header attached. The caller must read and close the body.
   */
  stream: async (path: string, params?: QueryParams, signal?: AbortSignal): Promise<Response> => {
    const response = await fetch(buildUrl(path, params), {
      headers: authHeaders({ Accept: 'text/event-stream, text/plain' }),
      signal,
    })
    if (!response.ok) {
      throw await errorFromResponse(response)
    }
    return response
  },
}
