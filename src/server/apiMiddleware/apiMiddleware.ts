import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect } from 'vite'
import {
  globalProviderRoot,
  resolveProviderRoot,
} from '../../core/agents/providerSource/providerSource'
import { apiRoutes } from '../api/apiRoutes/apiRoutes'
import { sendError, sendJson } from '../api/http/http'
import {
  dispatchRoutes,
  type RequestScope,
  type RouteServices,
} from '../api/routeContext/routeContext'
import type { createGlobalServices } from '../globalServices/globalServices'

/**
 * The `/api/` middleware: applies the cross-origin policy, resolves the
 * request's workspace and provider scope, and runs the first route that
 * answers. Personal Assistant requests run on the global settings root.
 */
export function createApiMiddleware(props: {
  services: RouteServices
  globalServices: ReturnType<typeof createGlobalServices>
}): Connect.NextHandleFunction {
  const { services } = props
  return async (request, response, next) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (!url.pathname.startsWith('/api/')) {
      next()
      return
    }
    if (!applyCors({ request, response }).allowed) return
    const scope = resolveRequestScope({ services, request, response, url })
    const activeGlobal = scope.globalRuntimeRoot
      ? props.globalServices.resolve(scope.globalRuntimeRoot)
      : null
    try {
      const { handled } = await dispatchRoutes({
        routes: apiRoutes,
        context: {
          ...services,
          ...(activeGlobal
            ? {
                options: { ...services.options, root: activeGlobal.root },
                workspaces: activeGlobal.workspaces,
                conversationRunner: activeGlobal.conversationRunner,
                conversationSummaries: activeGlobal.conversationSummaries,
              }
            : {}),
          ...scope.scope,
        },
      })
      if (handled) return
      sendJson({
        response,
        status: 404,
        body: { error: { code: 'E_NOT_FOUND', message: 'Unknown API route.' } },
      })
    } catch (error) {
      sendError({ response, error })
    }
  }
}

/**
 * In the desktop app only same-origin requests are allowed. Outside it the API
 * is a local tool with no cookie auth, so it reflects any origin.
 */
function applyCors(props: { request: IncomingMessage; response: ServerResponse }): {
  allowed: boolean
} {
  const { request, response } = props
  if (
    process.env.AGENT_CENTER_DESKTOP === '1' &&
    request.headers.origin &&
    request.headers.origin !== `http://${request.headers.host}`
  ) {
    response.statusCode = 403
    response.end('Cross-origin requests are not allowed.')
    return { allowed: false }
  }
  if (process.env.AGENT_CENTER_DESKTOP !== '1')
    response.setHeader('Access-Control-Allow-Origin', request.headers.origin ?? '*')
  response.setHeader('Vary', 'Origin')
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS')
  response.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, X-Ac-Workspace, X-Ac-Provider-Scope',
  )
  if (request.method === 'OPTIONS') {
    response.statusCode = 204
    response.end()
    return { allowed: false }
  }
  return { allowed: true }
}

function resolveRequestScope(props: {
  services: RouteServices
  request: IncomingMessage
  response: ServerResponse
  url: URL
}): { scope: RequestScope; globalRuntimeRoot?: string } {
  const { services, request, url } = props
  const root = services.options.root
  // Project panels (files, source control, npm scripts, terminal) follow the
  // workspace the client selected. Agent Center data stays canonical.
  const requestedWorkspace =
    url.searchParams.get('workspace') ??
    (typeof request.headers['x-ac-workspace'] === 'string'
      ? request.headers['x-ac-workspace']
      : null)
  let activeProjectRoot: Promise<string> | null = null
  // Provider requests use the Agent Center global accounts on the projects
  // screen, or when the Agent Center settings page asks for them.
  const isGlobalJobsRoute =
    url.pathname === '/api/jobs' || url.pathname.startsWith('/api/jobs/')
  const requestedGlobalScope =
    url.searchParams.get('scope') === 'global' || isGlobalJobsRoute
  const globalRoot = globalProviderRoot().root
  const globalScope =
    (services.homeGlobalScope ||
      requestedGlobalScope ||
      request.headers['x-ac-provider-scope'] === 'global') &&
    globalRoot
  const modelRoot = globalScope || root
  // Personal Assistant (sidebar chat + jobs) always operates on the global
  // root so project sidebars stay synced with the root Personal Assistant page.
  const useGlobalRuntime =
    requestedGlobalScope && Boolean(globalRoot) && globalRoot !== root
  return {
    scope: {
      request,
      response: props.response,
      url,
      requestedWorkspace,
      projectRoot: () =>
        (activeProjectRoot ??= services.workspaces.resolveRoot(requestedWorkspace)),
      globalScope,
      modelRoot,
      typeLayer: globalScope ? 'global' : 'project',
      accountRoot: () => resolveProviderRoot({ root: modelRoot }).providerRoot,
    },
    globalRuntimeRoot: useGlobalRuntime && globalRoot ? globalRoot : undefined,
  }
}
