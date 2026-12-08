import { rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'

import { handoffToolRequestSchema } from '../../../../schemas/handoffTools.schema'
import {
  executeHandoffTool,
  type HandoffToolResponse,
} from '../handoffToolExecutor/handoffToolExecutor'

const MAX_REQUEST = 1_000_000

/**
 * The local socket the handoff MCP servers call. It lives in the runtime's
 * private directory and serves one newline-delimited JSON request per
 * connection: `{ credential, tool, input }` in, `{ ok, result | error }` out.
 * The answer never echoes the credential.
 */
export function createHandoffToolServer(props: {
  root: string
  socketPath: string
  onChange?: () => void
}): { server: Server; listening: Promise<void>; close: () => Promise<void> } {
  rmSync(props.socketPath, { force: true })
  const reply = (socket: Socket, response: HandoffToolResponse) =>
    socket.end(`${JSON.stringify(response)}\n`)
  const server = createServer((socket) => {
    socket.setEncoding('utf8')
    let buffer = ''
    socket.on('error', () => undefined)
    socket.on('data', (chunk: string) => {
      buffer += chunk
      if (buffer.length > MAX_REQUEST) {
        socket.destroy()
        return
      }
      const newline = buffer.indexOf('\n')
      if (newline < 0) return
      const line = buffer.slice(0, newline)
      buffer = ''
      void (async () => {
        let request: unknown
        try {
          request = JSON.parse(line)
        } catch {
          reply(socket, {
            ok: false,
            error: { code: 'E_INVALID_ARGUMENTS', message: 'Invalid request.' },
          })
          return
        }
        const parsed = handoffToolRequestSchema.safeParse(request)
        if (!parsed.success) {
          reply(socket, {
            ok: false,
            error: { code: 'E_INVALID_ARGUMENTS', message: 'Invalid request.' },
          })
          return
        }
        const { response } = await executeHandoffTool({
          root: props.root,
          credential: parsed.data.credential,
          tool: parsed.data.tool,
          input: parsed.data.input,
          ...(props.onChange ? { onChange: props.onChange } : {}),
        })
        reply(socket, response)
      })()
    })
  })
  const listening = new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(props.socketPath, () => resolve())
  })
  return {
    server,
    listening,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          rmSync(props.socketPath, { force: true })
          resolve()
        })
      }),
  }
}
