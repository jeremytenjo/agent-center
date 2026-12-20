import {
  debugActionRequestSchema,
  debugSectionSchema,
  debugViewSchema,
} from '../../../../schemas/debug.schema'
import { listRegisteredDebugServers } from '../../../../core/runtime/debugServerRegistry/debugServerRegistry'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readDebugView } from '../../../debug/readDebugView/readDebugView'
import { runDebugAction } from '../../../debug/runDebugAction/runDebugAction'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'
import { z } from 'zod'

const unavailable = () =>
  new AgentCenterError({
    code: ERROR_CODES.selectionNotFound,
    message: 'That project server is no longer available. Refresh the project list.',
  })

/** Resolve a registered process and verify its identity before sending a bounded
 * diagnostic request. Never forward the caller's headers or a desktop token. */
async function resolveServer(id: string): Promise<{ url: string }> {
  const { servers } = await listRegisteredDebugServers()
  const server = servers.find((item) => item.id === id)
  if (!server) throw unavailable()
  const url = `http://127.0.0.1:${server.port}`
  const identity = await fetch(`${url}/api/debug/identity`, {
    signal: AbortSignal.timeout(1500),
    redirect: 'error',
  })
    .then(async (response) => (response.ok ? response.json() : null))
    .catch(() => null)
  if (identity?.id !== server.id || identity?.pid !== server.pid) throw unavailable()
  return { url }
}

export const debugRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/debug/identity',
    handle: ({ response }) =>
      sendJson({
        response,
        status: 200,
        body: { id: process.env.AGENT_CENTER_DEBUG_SERVER_ID, pid: process.pid },
      }),
  },
  {
    method: 'GET',
    path: '/api/debug/projects',
    handle: async ({ response }) => {
      const { servers } = await listRegisteredDebugServers()
      sendJson({
        response,
        status: 200,
        body: {
          projects: servers
            .filter((server) => server.pid !== process.pid)
            .map(({ id, name, port }) => ({ id, name, port })),
        },
      })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/debug\/project\/([a-f0-9-]{36})\/([a-z-]+)$/,
    handle: async (context) => {
      const section = debugSectionSchema.parse(context.match[2])
      const { url } = await resolveServer(context.match[1])
      const result = await fetch(`${url}/api/debug/${section}`, {
        signal: AbortSignal.timeout(20_000),
        redirect: 'error',
      })
      if (!result.ok)
        throw new Error('The project server could not read its diagnostics.')
      sendJson({
        response: context.response,
        status: 200,
        body: debugViewSchema.parse(await result.json()),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/debug\/project\/([a-f0-9-]{36})\/action$/,
    handle: async (context) => {
      const input = debugActionRequestSchema.parse(
        await readBody({ request: context.request }),
      )
      const { url } = await resolveServer(context.match[1])
      const result = await fetch(`${url}/api/debug/action`, {
        method: 'POST',
        body: JSON.stringify(input),
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(40_000),
        redirect: 'error',
      })
      if (!result.ok)
        throw new Error(
          (await result.json().catch(() => null))?.error?.message ??
            'The project action failed.',
        )
      sendJson({
        response: context.response,
        status: 200,
        body: z.object({ ok: z.literal(true) }).parse(await result.json()),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/debug/action',
    handle: async (context) => {
      const input = debugActionRequestSchema.parse(
        await readBody({ request: context.request }),
      )
      const result = await runDebugAction({ context, ...input })
      sendJson({ response: context.response, status: 200, body: result })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/debug\/([a-z-]+)$/,
    handle: async (context) => {
      const section = debugSectionSchema.parse(context.match[1])
      const { view } = await readDebugView({ context, section })
      sendJson({
        response: context.response,
        status: 200,
        body: debugViewSchema.parse(view),
      })
    },
  },
]
