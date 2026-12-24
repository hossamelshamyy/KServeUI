// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PlaygroundPanel, formatResponseBody, parseHeaders } from './PlaygroundPanel'

const gvr = { group: 'serving.kserve.io', version: 'v1beta1', resource: 'inferenceservices' }

afterEach(() => {
  vi.restoreAllMocks()
})

describe('playground helpers', () => {
  it('pretty prints JSON and keeps other bodies unchanged', () => {
    expect(formatResponseBody('{"predictions":[0]}')).toBe('{\n  "predictions": [\n    0\n  ]\n}')
    expect(formatResponseBody('plain text')).toBe('plain text')
    expect(formatResponseBody('')).toBe('')
  })

  it('parses extra headers strictly', () => {
    expect(parseHeaders('')).toEqual({})
    expect(parseHeaders('{"Authorization":"Bearer x","X-Trace":"1"}')).toEqual({
      Authorization: 'Bearer x',
      'X-Trace': '1',
    })
    expect(parseHeaders('{"X-Num": 1}')).toBeNull()
    expect(parseHeaders('[]')).toBeNull()
    expect(parseHeaders('{oops')).toBeNull()
  })
})

describe('PlaygroundPanel', () => {
  it('sends a predict request and shows the response', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 200,
          latencyMs: 120,
          contentType: 'application/json',
          body: '{"predictions":[0]}',
          truncated: false,
        }),
        { status: 200 },
      ),
    )

    render(<PlaygroundPanel gvr={gvr} kind="InferenceService" namespace="default" name="demo" />)

    expect(screen.getByLabelText('Request path')).toHaveValue('/v1/models/demo:predict')
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))

    expect(await screen.findByText('HTTP 200')).toBeInTheDocument()
    expect(screen.getAllByText('120 ms').length).toBeGreaterThan(0)
    expect(screen.getByText(/"predictions": \[/)).toBeInTheDocument()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('/api/v1/playground/infer')
    const sent = JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>
    expect(sent).toMatchObject({
      group: 'serving.kserve.io',
      version: 'v1beta1',
      resource: 'inferenceservices',
      namespace: 'default',
      name: 'demo',
      path: '/v1/models/demo:predict',
      method: 'POST',
    })
    expect(String(sent.body)).toContain('"instances"')
  })

  it('shows backend errors and validates headers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          kind: 'Status',
          status: 'Failure',
          message: 'this resource has no URL in status yet',
          code: 400,
        }),
        { status: 400 },
      ),
    )
    render(<PlaygroundPanel gvr={gvr} kind="InferenceService" namespace="default" name="demo" />)

    fireEvent.change(screen.getByLabelText('Extra headers (optional JSON)'), {
      target: { value: '{oops' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByText(/Headers must be a JSON object/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Extra headers (optional JSON)'), {
      target: { value: '{"Authorization":"Bearer abc"}' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByText('this resource has no URL in status yet')).toBeInTheDocument()
  })

  it('offers OpenAI-compatible presets for LLMInferenceServices', () => {
    render(
      <PlaygroundPanel
        gvr={{ group: 'serving.kserve.io', version: 'v1alpha2', resource: 'llminferenceservices' }}
        kind="LLMInferenceService"
        namespace="default"
        name="llm"
      />,
    )
    expect(screen.getByLabelText('Request path')).toHaveValue('/v1/chat/completions')
    fireEvent.change(screen.getByLabelText('Protocol'), { target: { value: 'models' } })
    expect(screen.getByLabelText('Request path')).toHaveValue('/v1/models')
    expect(screen.getByText('GET /v1/models')).toBeInTheDocument()
  })
})
