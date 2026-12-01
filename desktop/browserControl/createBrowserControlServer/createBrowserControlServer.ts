import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'

import type {
  BrowserControlWebContents,
  BrowserControlWindow,
} from '../browserControlTypes'
import {
  createAgentTabScope,
  type AgentTabScope,
} from '../createAgentTabScope/createAgentTabScope'
import {
  createTabDebugger,
  type TabDebugger,
} from '../createTabDebugger/createTabDebugger'
import { executeBrowserAction } from '../executeBrowserAction/executeBrowserAction'

export type {
  BrowserControlImage,
  BrowserControlRect,
  BrowserControlView,
  BrowserControlWebContents,
  BrowserControlWindow,
  BrowserTabInfo,
} from '../browserControlTypes'

/** The header a browser MCP server names its agent with; tabs are scoped per agent. */
export const BROWSER_AGENT_HEADER = 'x-agent-center-agent'
const DEFAULT_AGENT_ID = 'default'
const MAX_BODY_BYTES = 2 * 1024 * 1024

function sendJson(props: {
  response: ServerResponse
  status: number
  body: unknown
}): void {
  const payload = JSON.stringify(props.body)
  props.response.writeHead(props.status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  })
  props.response.end(payload)
}

function readJsonBody(props: {
  request: IncomingMessage
}): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    props.request.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body is too large.'))
        props.request.destroy()
        return
      }
      chunks.push(chunk)
    })
    props.request.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        const parsed: unknown = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Request body must be a JSON object.'))
          return
        }
        resolve(parsed as Record<string, unknown>)
      } catch {
        reject(new Error('Request body must be valid JSON.'))
      }
    })
    props.request.on('error', reject)
  })
}

function readBearerToken(props: { request: IncomingMessage }): string | undefined {
  const header = props.request.headers.authorization
  if (!header || !header.startsWith('Bearer ')) return undefined
  const token = header.slice('Bearer '.length).trim()
  return token || undefined
}

function readAgentId(props: { request: IncomingMessage }): string {
  const raw = props.request.headers[BROWSER_AGENT_HEADER]
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim()
  return value && value.length <= 200 ? value : DEFAULT_AGENT_ID
}

type WindowSession = {
  scope: AgentTabScope
  /** Calls run one at a time per window, so two agents' clicks and keys never interleave. */
  queue: Promise<unknown>
}

/**
 * Localhost HTTP bridge running inside the Electron main process so spawned
 * agent MCP servers can inspect and drive the project's Browser panel tabs
 * without exposing a remote debugging port or crossing project windows. Each
 * tab is driven through its own `webContents.debugger`, attached on first use.
 */
export function createBrowserControlServer(props: {
  resolveWindow: (props: { token: string }) => BrowserControlWindow | undefined
}): {
  start: () => Promise<{ url: string; port: number }>
  close: () => Promise<void>
} {
  let server: Server | undefined
  const sessions = new Map<string, WindowSession>()
  const debuggers = new WeakMap<BrowserControlWebContents, TabDebugger>()

  const debuggerFor = (args: { webContents: BrowserControlWebContents }): TabDebugger => {
    const existing = debuggers.get(args.webContents)
    if (existing?.isAttached()) return existing
    existing?.dispose()
    const { tab } = createTabDebugger({ webContents: args.webContents })
    debuggers.set(args.webContents, tab)
    return tab
  }
  const sessionFor = (token: string): WindowSession => {
    const existing = sessions.get(token)
    if (existing) return existing
    const created: WindowSession = {
      scope: createAgentTabScope().scope,
      queue: Promise.resolve(),
    }
    sessions.set(token, created)
    return created
  }

  const handleRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const token = readBearerToken({ request })
    if (!token) {
      sendJson({ response, status: 401, body: { error: 'Missing bearer token.' } })
      return
    }
    const target = props.resolveWindow({ token })
    if (!target || target.isDestroyed()) {
      sessions.delete(token)
      sendJson({
        response,
        status: 403,
        body: { error: 'Invalid or expired browser session.' },
      })
      return
    }
    try {
      const isTabs = request.method === 'GET' && request.url === '/tabs'
      const isAction = request.method === 'POST' && request.url === '/action'
      if (!isTabs && !isAction) {
        sendJson({ response, status: 404, body: { error: 'Not found.' } })
        return
      }
      const payload = isAction ? await readJsonBody({ request }) : { action: 'list_tabs' }
      const session = sessionFor(token)
      const run = session.queue.then(() =>
        executeBrowserAction({
          target,
          scope: session.scope,
          agentId: readAgentId({ request }),
          payload,
          debuggerFor,
        }),
      )
      session.queue = run.catch(() => undefined)
      sendJson({ response, status: 200, body: await run })
      return
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      sendJson({ response, status: 400, body: { error: message } })
    }
  }

  return {
    start: () =>
      new Promise((resolve, reject) => {
        if (server) {
          const address = server.address() as AddressInfo
          resolve({ url: `http://127.0.0.1:${address.port}`, port: address.port })
          return
        }
        const next = createServer((request, response) => {
          void handleRequest(request, response)
        })
        next.on('error', reject)
        next.listen(0, '127.0.0.1', () => {
          server = next
          const address = next.address() as AddressInfo
          resolve({ url: `http://127.0.0.1:${address.port}`, port: address.port })
        })
      }),
    close: () =>
      new Promise((resolve) => {
        if (!server) {
          resolve()
          return
        }
        const active = server
        server = undefined
        active.close(() => resolve())
      }),
  }
}
