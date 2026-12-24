// Copyright 2026 The KServe UI Authors
// SPDX-License-Identifier: MIT

export interface SseEvent {
  event: string
  data: string
}

/**
 * Incrementally parses a Server-Sent Events stream from a fetch response
 * body. Reads "event:" and "data:" fields, ignores comments and "retry:"
 * lines, and dispatches each event when a blank line is reached.
 *
 * Using fetch (instead of EventSource) lets the request carry the
 * Authorization header.
 */
export async function readSse(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: SseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const flushFrame = (frame: string) => {
    let event = 'message'
    const dataLines: string[] = []
    for (const rawLine of frame.split('\n')) {
      const line = rawLine.replace(/\r$/, '')
      if (line === '' || line.startsWith(':')) {
        continue
      }
      if (line.startsWith('event:')) {
        event = line.slice('event:'.length).trim()
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).replace(/^ /, ''))
      }
    }
    if (dataLines.length > 0) {
      onEvent({ event, data: dataLines.join('\n') })
    }
  }

  try {
    for (;;) {
      if (signal?.aborted) {
        return
      }
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        flushFrame(buffer.slice(0, boundary))
        buffer = buffer.slice(boundary + 2)
        boundary = buffer.indexOf('\n\n')
      }
    }
    buffer += decoder.decode()
    if (buffer.trim() !== '') {
      flushFrame(buffer)
    }
  } finally {
    reader.releaseLock()
  }
}
