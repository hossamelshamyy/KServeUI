// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { useEffect, useRef } from 'react'

import { api } from './client'
import { readSse } from './sse'

export interface WatchParams {
  group: string
  version: string
  resource: string
  namespace?: string
  labelSelector?: string
  enabled?: boolean
}

const RECONNECT_DELAY_MS = 3000

/**
 * Watches one resource kind through the backend SSE endpoint and calls
 * onEvent for every Kubernetes watch event. Reconnects after the stream ends
 * (the server closes streams after its timeout) until unmounted.
 */
export function useWatch(params: WatchParams, onEvent: (event: string, object: unknown) => void) {
  const callbackRef = useRef(onEvent)
  callbackRef.current = onEvent

  const { group, version, resource, namespace, labelSelector, enabled = true } = params

  useEffect(() => {
    if (!enabled) {
      return
    }
    const controller = new AbortController()
    let stopped = false

    const run = async () => {
      while (!stopped && !controller.signal.aborted) {
        try {
          const response = await api.stream(
            '/watch',
            {
              group: group === '' ? 'core' : group,
              version,
              resource,
              namespace,
              labelSelector,
              timeoutSeconds: 300,
            },
            controller.signal,
          )
          if (response.body) {
            await readSse(
              response.body,
              ({ event, data }) => {
                let object: unknown = undefined
                try {
                  object = JSON.parse(data)
                } catch {
                  object = undefined
                }
                callbackRef.current(event, object)
              },
              controller.signal,
            )
          }
        } catch {
          if (controller.signal.aborted) {
            return
          }
        }
        await sleep(RECONNECT_DELAY_MS, controller.signal)
      }
    }

    void run()
    return () => {
      stopped = true
      controller.abort()
    }
  }, [group, version, resource, namespace, labelSelector, enabled])
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      resolve()
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
