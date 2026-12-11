import type { IncomingMessage, ServerResponse } from 'node:http'

import type { createAgentConversationSummaryReader } from '../../../core/agents/agentConversations/agentConversations'
import type { TerminalRuntime } from '../../terminalPlugin/terminalRuntime'
import type { createAgentPreviews } from '../../agents/agentPreviews/agentPreviews'
import type {
  createConversationRuntimeSupervisor,
  createRuntimeSupervisor,
} from '../../agents/runtimeRecovery/supervisor'
import type { createElectronPreviews } from '../../electronPreview/electronPreview'
import type { createReviewServer } from '../../reviewPages/reviewServer/reviewServer'
import type { createDevServers } from '../../workspaces/devServers'
import type { WorkspaceRoots } from '../../workspaces/workspaceRoots'

export type AgentCenterApiOptions = {
  root: string
  /** The project's own development server; Main keeps using this origin. */
  mainAppUrl?: string
  workspaces?: WorkspaceRoots
  /** Filled in by the terminal plugin so this API can list and end sessions. */
  terminalLifecycle?: TerminalRuntime
  /** `packages/schemas` in the Agent Center installation projects import types from. */
  schemasPackageDirectory?: string
}

export type ApiBroadcastEvent = {
  type: string
  path?: string
  paths?: string[]
  structural?: boolean
  line?: number
  column?: number
  /** handoffs-changed: the newest handoff event sequence and the records it touched, by id. */
  sequence?: number
  initiativeIds?: string[]
  handoffIds?: string[]
  at: string
}

/** Long-lived services the plugin creates once and every route shares. */
export type RouteServices = {
  options: AgentCenterApiOptions
  schemasPackageDirectory: string
  previews: ReturnType<typeof createAgentPreviews>
  workspaces: WorkspaceRoots
  devServers: ReturnType<typeof createDevServers>
  electronPreviews: ReturnType<typeof createElectronPreviews>
  defaultMainPreviewUrl: () => string
  defaultMainPreviewPort: () => number
  /** Main's preview address from preview.port, with a legacy local override as fallback. */
  mainPreviewUrl: () => Promise<string>
  runner: ReturnType<typeof createRuntimeSupervisor>
  /** The projects screen manages only the Agent Center global provider accounts. */
  homeGlobalScope: boolean
  conversationRunner: ReturnType<typeof createConversationRuntimeSupervisor>
  conversationSummaries: ReturnType<typeof createAgentConversationSummaryReader>
  /** Created on first use. */
  reviewServer: () => ReturnType<typeof createReviewServer>
  /** Open `/api/events` streams. */
  clients: Set<ServerResponse>
  broadcast: (event: ApiBroadcastEvent) => void
  scheduleBroadcast: (path: string) => void
  publishingHostToken: string | undefined
}

/** What one request resolved before any route ran. */
export type RequestScope = {
  request: IncomingMessage
  response: ServerResponse
  url: URL
  /** The workspace the client selected (query or `X-Ac-Workspace`). */
  requestedWorkspace: string | null
  /** Project panels (files, source control, terminal) follow the selected workspace. */
  projectRoot: () => Promise<string>
  /** The global settings root when this request uses global provider accounts. */
  globalScope: string | false | null
  modelRoot: string
  /** Agent types edit Agent Center settings in global scope, else this project. */
  typeLayer: 'global' | 'project'
  /** The root that owns the provider sign-ins this request uses. */
  accountRoot: () => string
}

export type RouteContext = RouteServices & RequestScope

export type RouteProps = RouteContext & {
  /** The path match; for a string path, the whole path as a one-element match. */
  match: RegExpMatchArray
}

export type HttpMethod = 'GET' | 'HEAD' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

/** Returned by a handler that did not answer, so the next matching route runs. */
export const nextRoute = Symbol('nextRoute')

export type Route = {
  /** Any method when omitted. */
  method?: HttpMethod
  path: string | string[] | RegExp
  /** An extra guard that runs after the method and path match. */
  when?: (props: RouteProps) => boolean
  /**
   * Answers the request, or returns `nextRoute` to let a later matching route
   * answer it. A handler may return before a streamed response is written.
   */
  handle: (
    props: RouteProps,
  ) => Promise<void | typeof nextRoute> | void | typeof nextRoute
}

function matchPath(props: {
  path: Route['path']
  pathname: string
}): RegExpMatchArray | null {
  if (props.path instanceof RegExp) return props.pathname.match(props.path)
  const paths = typeof props.path === 'string' ? [props.path] : props.path
  if (!paths.includes(props.pathname)) return null
  const match = [props.pathname] as unknown as RegExpMatchArray
  match.index = 0
  match.input = props.pathname
  return match
}

/** Runs the first route that answers the request, in table order. */
export async function dispatchRoutes(props: {
  routes: Route[]
  context: RouteContext
}): Promise<{ handled: boolean }> {
  const { request, url } = props.context
  for (const route of props.routes) {
    if (route.method && route.method !== request.method) continue
    const match = matchPath({ path: route.path, pathname: url.pathname })
    if (!match) continue
    const routeProps: RouteProps = { ...props.context, match }
    if (route.when && !route.when(routeProps)) continue
    if ((await route.handle(routeProps)) !== nextRoute) return { handled: true }
  }
  return { handled: false }
}
