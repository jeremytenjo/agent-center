import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

/** One Messages API request the mock received, as the model provider would see it. */
export type RecordedRequest = {
  at: number
  model: string
  stream: boolean
  system: unknown
  tools: unknown[]
  messages: unknown[]
}

function readBody(props: { request: IncomingMessage }): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = ''
    props.request.on('data', (chunk: Buffer) => {
      body += String(chunk)
    })
    props.request.on('end', () => resolve(body))
    props.request.on('error', reject)
  })
}

/**
 * A scripted stand-in for the Anthropic Messages API. It records every
 * request and answers each with a short text reply, streamed the way the API
 * streams it, so the real Claude Code CLI runs end to end without a model,
 * an account, or a cost. What it measures is the harness: process starts,
 * session loads, queueing, and the shape of each request.
 */
export function createMockAnthropicServer(props: {
  /** Delay before each reply, to stand in for model latency. Default 0. */
  latencyMs?: number
  reply?: (props: { index: number; request: RecordedRequest }) => string
}): {
  start: () => Promise<{ url: string }>
  requests: RecordedRequest[]
  close: () => Promise<void>
} {
  const requests: RecordedRequest[] = []
  let server: Server | undefined

  const handle = async (
    request: IncomingMessage,
    response: import('node:http').ServerResponse,
  ) => {
    const body = await readBody({ request })
    const isMessages =
      request.method === 'POST' &&
      (request.url ?? '').startsWith('/v1/messages') &&
      !(request.url ?? '').includes('count_tokens')
    if (!isMessages) {
      response.writeHead(404, { 'content-type': 'application/json' })
      response.end(
        '{"type":"error","error":{"type":"not_found_error","message":"Not mocked."}}',
      )
      return
    }
    const parsed = JSON.parse(body || '{}') as Record<string, unknown>
    const recorded: RecordedRequest = {
      at: Date.now(),
      model: String(parsed.model ?? ''),
      stream: parsed.stream === true,
      system: parsed.system,
      tools: Array.isArray(parsed.tools) ? parsed.tools : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    }
    requests.push(recorded)
    const text =
      props.reply?.({ index: requests.length, request: recorded }) ??
      `Mock reply ${requests.length}.`
    if (props.latencyMs)
      await new Promise((resolve) => setTimeout(resolve, props.latencyMs))
    const usage = { input_tokens: 10, output_tokens: 5 }
    const message = {
      id: `msg_${requests.length}`,
      type: 'message',
      role: 'assistant',
      model: recorded.model,
      stop_sequence: null,
    }
    if (!recorded.stream) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          ...message,
          content: [{ type: 'text', text }],
          stop_reason: 'end_turn',
          usage,
        }),
      )
      return
    }
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (type: string, data: Record<string, unknown>): void => {
      response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    }
    send('message_start', {
      message: {
        ...message,
        content: [],
        stop_reason: null,
        usage: { ...usage, output_tokens: 1 },
      },
    })
    send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    send('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })
    send('content_block_stop', { index: 0 })
    send('message_delta', {
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 5 },
    })
    send('message_stop', {})
    response.end()
  }

  return {
    requests,
    start: () =>
      new Promise((resolve, reject) => {
        const next = createServer((request, response) => {
          void handle(request, response).catch((error: unknown) => {
            response.writeHead(500, { 'content-type': 'application/json' })
            response.end(JSON.stringify({ error: String(error) }))
          })
        })
        next.on('error', reject)
        next.listen(0, '127.0.0.1', () => {
          server = next
          resolve({ url: `http://127.0.0.1:${(next.address() as AddressInfo).port}` })
        })
      }),
    close: () =>
      new Promise((resolve) => {
        if (!server) {
          resolve()
          return
        }
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
