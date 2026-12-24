// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'

import { readSse, type SseEvent } from './sse'

function streamFrom(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    },
  })
}

describe('readSse', () => {
  it('parses events that are split across chunks', async () => {
    const events: SseEvent[] = []
    await readSse(
      streamFrom([
        'retry: 3000\n\n',
        'event: ADDED\nda',
        'ta: {"a":1}\n\n',
        ': a comment\n\n',
        'event: MODIFIED\ndata: {"b":2}\ndata: second line\n\n',
      ]),
      (event) => events.push(event),
    )

    expect(events).toEqual([
      { event: 'ADDED', data: '{"a":1}' },
      { event: 'MODIFIED', data: '{"b":2}\nsecond line' },
    ])
  })

  it('handles CRLF line endings and a final event without a blank line', async () => {
    const events: SseEvent[] = []
    await readSse(streamFrom(['event: DELETED\r\ndata: {"a":1}\r\n\r\n']), (event) =>
      events.push(event),
    )
    expect(events).toEqual([{ event: 'DELETED', data: '{"a":1}' }])
  })
})
