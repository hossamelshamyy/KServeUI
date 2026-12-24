// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { useEffect, useRef, useState } from 'react'

import { api } from '@/api/client'
import { errorMessage } from '@/api/errors'
import type { KubeResource } from '@/api/types'
import { Alert } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/design-system/ui/dialog'
import { Select } from '@/design-system/ui/input'

interface LogsDialogProps {
  namespace: string
  pod: KubeResource
  open: boolean
  onOpenChange: (open: boolean) => void
}

type StreamStatus = 'idle' | 'streaming' | 'ended' | 'error'

function containerNames(pod: KubeResource): string[] {
  const spec = pod.spec as { containers?: { name?: unknown }[] } | undefined
  const containers = Array.isArray(spec?.containers) ? spec.containers : []
  return containers
    .map((container) => container.name)
    .filter((name): name is string => typeof name === 'string' && name !== '')
}

/** Streams the logs of one pod container, following them until stopped or closed. */
export function LogsDialog({ namespace, pod, open, onOpenChange }: LogsDialogProps) {
  const podName = pod.metadata?.name ?? ''
  const containers = containerNames(pod)
  const containerKey = containers.join('|')

  const [container, setContainer] = useState(containers[0] ?? '')
  const [follow, setFollow] = useState(true)
  const [content, setContent] = useState('')
  const [status, setStatus] = useState<StreamStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [run, setRun] = useState(0)
  const preRef = useRef<HTMLPreElement>(null)
  const controllerRef = useRef<AbortController | null>(null)

  // Reset the container selection whenever the dialog opens for a pod.
  useEffect(() => {
    if (open) {
      setContainer(containerKey.split('|').filter(Boolean)[0] ?? '')
      setRun((value) => value + 1)
    }
  }, [open, podName, containerKey])

  useEffect(() => {
    if (!open || podName === '') {
      return
    }
    const controller = new AbortController()
    controllerRef.current = controller
    setContent('')
    setError(null)
    setStatus('streaming')

    void (async () => {
      try {
        const response = await api.stream(
          `/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(podName)}/logs`,
          {
            container: container || undefined,
            follow: follow ? 'true' : undefined,
            tailLines: follow ? 200 : 500,
          },
          controller.signal,
        )
        const reader = response.body?.getReader()
        if (!reader) {
          setStatus('ended')
          return
        }
        const decoder = new TextDecoder()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) {
            break
          }
          const chunk = decoder.decode(value, { stream: true })
          setContent((previous) => (previous + chunk).slice(-200_000))
        }
        reader.releaseLock()
        if (!controller.signal.aborted) {
          const tail = decoder.decode()
          if (tail) {
            setContent((previous) => (previous + tail).slice(-200_000))
          }
          setStatus('ended')
        }
      } catch (caught) {
        if (controller.signal.aborted) {
          setStatus('ended')
          return
        }
        setError(errorMessage(caught))
        setStatus('error')
      }
    })()

    return () => {
      controller.abort()
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
    }
  }, [open, namespace, podName, container, follow, run])

  useEffect(() => {
    const element = preRef.current
    if (element) {
      element.scrollTop = element.scrollHeight
    }
  }, [content])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-all">Logs · {podName}</DialogTitle>
          <DialogDescription>Namespace {namespace}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-3">
          {containers.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-neutral-dark">Container</span>
              <Select value={container} onChange={(event) => setContainer(event.target.value)}>
                {containers.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={follow}
              onChange={(event) => setFollow(event.target.checked)}
              className="size-4 accent-primary"
            />
            Follow
          </label>
          <Button variant="outline" size="sm" onClick={() => setRun((value) => value + 1)}>
            Restart stream
          </Button>
          {status === 'streaming' && (
            <Button variant="ghost" size="sm" onClick={() => controllerRef.current?.abort()}>
              Stop
            </Button>
          )}
          <Badge
            variant={
              status === 'streaming'
                ? 'default'
                : status === 'error'
                  ? 'danger'
                  : status === 'ended'
                    ? 'secondary'
                    : 'outline'
            }
          >
            {status}
          </Badge>
        </div>

        {error && <Alert variant="danger">{error}</Alert>}

        <pre
          ref={preRef}
          aria-label={`Logs of ${podName}`}
          tabIndex={0}
          className="max-h-[55vh] min-h-48 overflow-auto rounded-control bg-code-bg p-3 font-mono text-xs whitespace-pre-wrap text-code-text"
        >
          {content || (status === 'streaming' ? 'Waiting for log output…' : 'No log output.')}
        </pre>

        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
