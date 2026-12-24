// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { Play } from 'lucide-react'
import { useMemo, useState } from 'react'

import { api } from '@/api/client'
import { errorMessage } from '@/api/errors'
import type { Gvr, PlaygroundResponse } from '@/api/types'
import { Alert, Skeleton } from '@/design-system/ui/alert'
import { Badge } from '@/design-system/ui/badge'
import { Button } from '@/design-system/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/ui/card'
import { Input, Label, Select, Textarea } from '@/design-system/ui/input'

interface Protocol {
  id: string
  label: string
  method: 'POST' | 'GET'
  path: string
  example: string
}

function protocolsFor(kind: string, name: string): Protocol[] {
  if (kind === 'LLMInferenceService') {
    return [
      {
        id: 'chat',
        label: 'Chat completions (OpenAI compatible)',
        method: 'POST',
        path: '/v1/chat/completions',
        example: JSON.stringify(
          { model: name, messages: [{ role: 'user', content: 'Hello' }], max_tokens: 32 },
          null,
          2,
        ),
      },
      {
        id: 'completions',
        label: 'Completions (OpenAI compatible)',
        method: 'POST',
        path: '/v1/completions',
        example: JSON.stringify({ model: name, prompt: 'Hello', max_tokens: 16 }, null, 2),
      },
      {
        id: 'models',
        label: 'List models',
        method: 'GET',
        path: '/v1/models',
        example: '',
      },
    ]
  }
  return [
    {
      id: 'predict',
      label: 'Predict (v1)',
      method: 'POST',
      path: `/v1/models/${name}:predict`,
      example: JSON.stringify({ instances: [[6.8, 2.8, 4.8, 1.4]] }, null, 2),
    },
    {
      id: 'infer',
      label: 'Infer (v2)',
      method: 'POST',
      path: `/v2/models/${name}/infer`,
      example: JSON.stringify(
        {
          inputs: [
            { name: 'input-0', shape: [1, 4], datatype: 'FP32', data: [[6.8, 2.8, 4.8, 1.4]] },
          ],
        },
        null,
        2,
      ),
    },
    {
      id: 'explain',
      label: 'Explain (v1)',
      method: 'POST',
      path: `/v1/models/${name}:explain`,
      example: JSON.stringify({ instances: [[6.8, 2.8, 4.8, 1.4]] }, null, 2),
    },
    {
      id: 'health',
      label: 'Model health',
      method: 'GET',
      path: `/v1/models/${name}`,
      example: '',
    },
  ]
}

/** Pretty prints a JSON response body when possible. */
export function formatResponseBody(body: string): string {
  const trimmed = body.trim()
  if (trimmed === '') {
    return ''
  }
  try {
    return JSON.stringify(JSON.parse(trimmed) as unknown, null, 2)
  } catch {
    return body
  }
}

/** Parses the optional extra headers JSON object. */
export function parseHeaders(text: string): Record<string, string> | null {
  if (text.trim() === '') {
    return {}
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null
    }
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== 'string') {
        return null
      }
      headers[key] = value
    }
    return headers
  } catch {
    return null
  }
}

interface HistoryEntry {
  id: number
  label: string
  status: number
  latencyMs: number
}

interface PlaygroundPanelProps {
  gvr: Gvr
  kind: string
  namespace: string
  name: string
}

/**
 * Sends test inference requests to a deployed service through the backend.
 * The backend derives the destination from the service status URL; this form
 * only chooses the path, method, optional headers and body.
 */
export function PlaygroundPanel({ gvr, kind, namespace, name }: PlaygroundPanelProps) {
  const protocols = useMemo(() => protocolsFor(kind, name), [kind, name])
  const [protocolId, setProtocolId] = useState(protocols[0].id)
  const selected = protocols.find((protocol) => protocol.id === protocolId) ?? protocols[0]

  const [path, setPath] = useState(selected.path)
  const [body, setBody] = useState(selected.example)
  const [headersText, setHeadersText] = useState('')
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<PlaygroundResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [requestCounter, setRequestCounter] = useState(0)

  const chooseProtocol = (id: string) => {
    const next = protocols.find((protocol) => protocol.id === id) ?? protocols[0]
    setProtocolId(next.id)
    setPath(next.path)
    setBody(next.example)
  }

  const send = async () => {
    setError(null)
    setResult(null)
    if (!path.startsWith('/')) {
      setError('The request path must start with "/".')
      return
    }
    const headers = parseHeaders(headersText)
    if (headers === null) {
      setError(
        'Headers must be a JSON object with string values, for example {"Authorization":"Bearer …"}.',
      )
      return
    }
    setSending(true)
    try {
      const response = await api.post<PlaygroundResponse>(
        '/playground/infer',
        {
          group: gvr.group === '' ? 'core' : gvr.group,
          version: gvr.version,
          resource: gvr.resource,
          namespace,
          name,
          path,
          method: selected.method,
          headers,
          body,
        },
        {},
      )
      setResult(response)
      setRequestCounter((value) => value + 1)
      setHistory((entries) =>
        [
          {
            id: Date.now(),
            label: `${selected.label} · ${path}`,
            status: response.status,
            latencyMs: response.latencyMs,
          },
          ...entries,
        ].slice(0, 5),
      )
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Inference playground</CardTitle>
          <CardDescription>
            Send a test request to {name}. The backend calls the service URL from its status; the
            request goes nowhere else. Up to 1 MiB request, 10 MiB response, 60 s timeout.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="playground-protocol">Protocol</Label>
              <Select
                id="playground-protocol"
                value={protocolId}
                onChange={(event) => chooseProtocol(event.target.value)}
                className="w-full"
              >
                {protocols.map((protocol) => (
                  <option key={protocol.id} value={protocol.id}>
                    {protocol.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="playground-path">Request path</Label>
              <Input
                id="playground-path"
                value={path}
                onChange={(event) => setPath(event.target.value)}
                className="font-mono text-xs"
                spellCheck={false}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="playground-headers">Extra headers (optional JSON)</Label>
            <Textarea
              id="playground-headers"
              rows={2}
              value={headersText}
              onChange={(event) => setHeadersText(event.target.value)}
              placeholder={'{"Authorization": "Bearer <token for the model endpoint>"}'}
              className="text-xs"
              spellCheck={false}
            />
            <p className="text-xs text-neutral-dark">
              Only Authorization, Content-Type and x-* headers are forwarded. Your Kubernetes token
              is never sent to the model.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="playground-body">Request body</Label>
            <Textarea
              id="playground-body"
              rows={7}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              className="text-xs leading-relaxed"
              spellCheck={false}
              placeholder={selected.method === 'GET' ? 'No body for GET requests.' : '{}'}
            />
          </div>

          {error && <Alert variant="danger">{error}</Alert>}

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void send()} disabled={sending}>
              <Play aria-hidden="true" />
              {sending ? 'Sending…' : 'Send request'}
            </Button>
            <span className="text-xs text-neutral-dark">
              {selected.method} {path || '/'}
            </span>
          </div>
        </CardContent>
      </Card>

      {sending && <Skeleton className="h-28 w-full" aria-busy="true" />}

      {result && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-center gap-3">
            <CardTitle>Response</CardTitle>
            <Badge
              variant={
                result.status >= 200 && result.status < 300
                  ? 'success'
                  : result.status >= 500
                    ? 'danger'
                    : 'warning'
              }
            >
              HTTP {result.status}
            </Badge>
            <span className="text-xs text-neutral-dark">{result.latencyMs} ms</span>
            {result.truncated && <Badge variant="warning">Response truncated at 10 MiB</Badge>}
          </CardHeader>
          <CardContent className="pt-0">
            <pre
              key={requestCounter}
              className="max-h-[50vh] overflow-auto rounded-control bg-code-bg p-3 font-mono text-xs text-code-text"
            >
              {formatResponseBody(result.body) || '(empty body)'}
            </pre>
          </CardContent>
        </Card>
      )}

      {history.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Recent requests</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <ul className="flex flex-col gap-1 text-xs">
              {history.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center gap-2 text-neutral-dark">
                  <Badge variant={entry.status < 400 ? 'success' : 'danger'}>{entry.status}</Badge>
                  <span className="font-mono break-all">{entry.label}</span>
                  <span>{entry.latencyMs} ms</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
