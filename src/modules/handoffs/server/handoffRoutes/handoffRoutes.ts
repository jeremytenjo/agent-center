import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

import { z } from 'zod'

import { readBody, sendJson } from '../../../../server/api/http/http'
import type { Route, RouteProps } from '../../../../server/api/routeContext/routeContext'
import { initiativeHumanActionInputSchema } from '../../../../schemas/handoff.schema'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  assignHandoffDestination,
  cancelHandoff,
  createHandoff,
  createHandoffRevision,
  getHandoff,
  listHandoffs,
} from '../../core/handoffs/handoffs'
import {
  authorizeInitiative,
  cancelInitiative,
  pauseInitiative,
  resumeInitiative,
  revokeInitiativeAuthorization,
} from '../../core/initiativeAuthorization/initiativeAuthorization'
import {
  createInitiative,
  getInitiative,
  listInitiativeHistory,
  listInitiatives,
  requestInitiativeAuthorization,
  reviseInitiativeScope,
} from '../../core/initiatives/initiatives'
import { decideClarification } from '../../core/handoffClarifications/answerClarification/answerClarification'
import {
  getClarification,
  listManagerDecisions,
} from '../../core/handoffClarifications/clarificationQueries'
import { announceHandoffChanges } from '../handoffChangeEvents/handoffChangeEvents'
import { handoffViewRoutes } from '../handoffViewRoutes/handoffViewRoutes'

/**
 * Initiative and handoff endpoints. Handlers validate, call the shared core,
 * and broadcast `handoffs-changed`. There are no execution endpoints and no
 * free-form status mutations: every change is a named domain operation.
 *
 * Trust: the local API has no user authentication, and agents can reach it.
 * Every mutation here therefore requires the desktop host token, which only
 * the Electron main process holds (it is removed from this process's
 * environment, so agents never inherit it). Agents change initiatives and
 * handoffs only through their handoff tools, which bind the caller's
 * conversation identity; a conversation id in an HTTP body is never trusted.
 * A `confirmHuman` flag or a name in the body is recorded but is not treated
 * as proof of a human. Reads stay open so the UI can show state.
 */

const uuid = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'
const initiativePath = (suffix = '') => new RegExp(`^/api/initiatives/${uuid}${suffix}$`)
const handoffPath = (suffix = '') => new RegExp(`^/api/handoffs/${uuid}${suffix}$`)
const clarificationPath = (suffix = '') =>
  new RegExp(`^/api/handoffs/clarifications/${uuid}${suffix}$`)

const HOST_HEADER = 'x-agent-center-host'

/** Whether the request carries the desktop host token. */
export function isTrustedHostRequest(props: {
  request: IncomingMessage
  hostToken: string | undefined
}): { trusted: boolean } {
  const token = props.request.headers[HOST_HEADER]
  return {
    trusted: Boolean(
      props.hostToken &&
      typeof token === 'string' &&
      Buffer.byteLength(token) === Buffer.byteLength(props.hostToken) &&
      timingSafeEqual(Buffer.from(token), Buffer.from(props.hostToken)),
    ),
  }
}

const trustedHost = (props: RouteProps): boolean =>
  isTrustedHostRequest({
    request: props.request,
    hostToken: props.publishingHostToken,
  }).trusted

const hostRequired = () =>
  new AgentCenterError({
    code: ERROR_CODES.repositoryBoundary,
    message:
      'Changing initiatives and handoffs over the local API needs the Agent Center desktop host. Agents use their handoff tools instead.',
  })

/** Wraps a mutation so it runs only for the trusted desktop host. */
const hostOnly = (route: Route): Route => ({
  ...route,
  handle: async (props) => {
    if (!trustedHost(props)) throw hostRequired()
    await route.handle(props)
  },
})

const queryOf = (props: { url: URL }): Record<string, string> =>
  Object.fromEntries(props.url.searchParams.entries())

/** Announces the committed change on `/api/events`, with the ids it touched. */
const changed = (props: RouteProps): Promise<void> =>
  announceHandoffChanges({ root: props.options.root, broadcast: props.broadcast })

const expectedScopeBodySchema = z
  .object({ expectedScopeVersion: z.number().int().min(1) })
  .strict()

const parseBody = <T>(props: { schema: z.ZodType<T, unknown>; value: unknown }): T => {
  const result = props.schema.safeParse(props.value)
  if (!result.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: result.error.issues[0]?.message ?? 'The request is invalid.',
    })
  return result.data
}

const historyQuery = (props: { url: URL }) => ({
  afterSequence: Number(props.url.searchParams.get('after') ?? 0) || 0,
  limit: Number(props.url.searchParams.get('limit') ?? 100) || 100,
})

type HumanAction = typeof pauseInitiative

const humanInitiativeRoute = (props: { suffix: string; action: HumanAction }): Route =>
  hostOnly({
    method: 'POST',
    path: initiativePath(props.suffix),
    handle: async (route) => {
      const body = await props.action({
        root: route.options.root,
        initiativeId: route.match[1],
        input: await readBody({ request: route.request }),
        trustedHost: trustedHost(route),
      })
      await changed(route)
      sendJson({ response: route.response, status: 200, body })
    },
  })

const routes: Route[] = [
  {
    method: 'GET',
    path: '/api/initiatives',
    handle: async ({ response, url, options }) => {
      sendJson({
        response,
        status: 200,
        body: await listInitiatives({
          root: options.root,
          query: queryOf({ url }),
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/initiatives',
    handle: async (route) => {
      const body = await createInitiative({
        root: route.options.root,
        input: await readBody({ request: route.request }),
      })
      await changed(route)
      sendJson({ response: route.response, status: 201, body })
    },
  },
  {
    method: 'GET',
    path: initiativePath(),
    handle: async ({ response, options, match }) => {
      sendJson({
        response,
        status: 200,
        body: await getInitiative({
          root: options.root,
          initiativeId: match[1],
        }),
      })
    },
  },
  {
    method: 'GET',
    path: initiativePath('/history'),
    handle: async ({ response, options, match, url }) => {
      const query = historyQuery({ url })
      sendJson({
        response,
        status: 200,
        body: await listInitiativeHistory({
          root: options.root,
          initiativeId: match[1],
          afterSequence: query.afterSequence,
          limit: query.limit,
        }),
      })
    },
  },
  {
    method: 'POST',
    path: initiativePath('/scope'),
    handle: async (route) => {
      const body = await reviseInitiativeScope({
        root: route.options.root,
        initiativeId: route.match[1],
        input: await readBody({ request: route.request }),
      })
      await changed(route)
      sendJson({ response: route.response, status: 201, body })
    },
  },
  {
    method: 'POST',
    path: initiativePath('/authorization-request'),
    handle: async (route) => {
      const input = parseBody({
        schema: expectedScopeBodySchema,
        value: await readBody({ request: route.request }),
      })
      const body = await requestInitiativeAuthorization({
        root: route.options.root,
        initiativeId: route.match[1],
        expectedScopeVersion: input.expectedScopeVersion,
      })
      await changed(route)
      sendJson({ response: route.response, status: 200, body })
    },
  },
  {
    method: 'POST',
    path: initiativePath('/authorize'),
    handle: async (route) => {
      const body = await authorizeInitiative({
        root: route.options.root,
        initiativeId: route.match[1],
        input: await readBody({ request: route.request }),
        trustedHost: trustedHost(route),
      })
      await changed(route)
      sendJson({ response: route.response, status: 200, body })
    },
  },
  humanInitiativeRoute({ suffix: '/pause', action: pauseInitiative }),
  humanInitiativeRoute({ suffix: '/resume', action: resumeInitiative }),
  humanInitiativeRoute({
    suffix: '/revoke',
    action: revokeInitiativeAuthorization,
  }),
  humanInitiativeRoute({ suffix: '/cancel', action: cancelInitiative }),
  {
    method: 'GET',
    path: '/api/handoffs',
    handle: async ({ response, url, options }) => {
      sendJson({
        response,
        status: 200,
        body: await listHandoffs({
          root: options.root,
          query: queryOf({ url }),
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/handoffs',
    handle: async (route) => {
      const body = await createHandoff({
        root: route.options.root,
        input: await readBody({ request: route.request }),
      })
      await changed(route)
      sendJson({ response: route.response, status: 201, body })
    },
  },
  // GET /api/handoffs/overview and /api/handoffs/:id are the read views.
  ...handoffViewRoutes,
  {
    method: 'GET',
    path: handoffPath('/history'),
    handle: async ({ response, options, match, url }) => {
      const { handoff } = await getHandoff({
        root: options.root,
        handoffId: match[1],
      })
      const query = historyQuery({ url })
      sendJson({
        response,
        status: 200,
        body: await listInitiativeHistory({
          root: options.root,
          initiativeId: handoff.initiativeId,
          handoffId: handoff.id,
          afterSequence: query.afterSequence,
          limit: query.limit,
        }),
      })
    },
  },
  {
    method: 'POST',
    path: handoffPath('/revisions'),
    handle: async (route) => {
      const body = await createHandoffRevision({
        root: route.options.root,
        handoffId: route.match[1],
        input: await readBody({ request: route.request }),
      })
      await changed(route)
      sendJson({ response: route.response, status: 201, body })
    },
  },
  {
    method: 'POST',
    path: handoffPath('/destination'),
    handle: async (route) => {
      const body = await assignHandoffDestination({
        root: route.options.root,
        handoffId: route.match[1],
        input: await readBody({ request: route.request }),
      })
      await changed(route)
      sendJson({ response: route.response, status: 200, body })
    },
  },
  {
    method: 'POST',
    path: handoffPath('/cancel'),
    handle: async (route) => {
      const input = parseBody({
        schema: initiativeHumanActionInputSchema,
        value: await readBody({ request: route.request }),
      })
      const body = await cancelHandoff({
        root: route.options.root,
        handoffId: route.match[1],
        actor: {
          kind: 'human',
          name: input.actedBy,
          trusted: trustedHost(route),
        },
        reason: input.reason,
      })
      await changed(route)
      sendJson({ response: route.response, status: 200, body })
    },
  },
  {
    method: 'GET',
    path: '/api/handoffs/decisions',
    handle: async ({ response, url, options }) => {
      const managerConversationId = url.searchParams.get('managerConversationId') ?? ''
      if (!/^[0-9a-f-]{36}$/.test(managerConversationId))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Name the Manager conversation.',
        })
      sendJson({
        response,
        status: 200,
        body: await listManagerDecisions({ root: options.root, managerConversationId }),
      })
    },
  },
  {
    method: 'GET',
    path: clarificationPath(),
    handle: async ({ response, match, options }) => {
      sendJson({
        response,
        status: 200,
        body: await getClarification({ root: options.root, clarificationId: match[1] }),
      })
    },
  },
  {
    // The user's decision on an escalated question; only the desktop host sends it.
    method: 'POST',
    path: clarificationPath('/decision'),
    handle: async (route) => {
      const body = await decideClarification({
        root: route.options.root,
        clarificationId: route.match[1],
        input: await readBody({ request: route.request }),
        trustedHost: trustedHost(route),
      })
      await changed(route)
      sendJson({ response: route.response, status: 200, body })
    },
  },
]

export const handoffRoutes: Route[] = routes.map((route) =>
  route.method === 'GET' ? route : hostOnly(route),
)
