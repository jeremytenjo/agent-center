import { convertProjectSettings } from './convertProjectSettings/convertProjectSettings'
import { restoreHostNodeEnv } from '../core/runtime/hostNodeEnv/hostNodeEnv'
import { scheduleActivityReconciliation } from '../core/activity/reconcileActivity/reconcileActivity'
import { createAgentPreviews } from './agents/agentPreviews/agentPreviews'
import { createDevServers } from './workspaces/devServers'
import { createWorkspaceRoots } from './workspaces/workspaceRoots'
import { applyPreviewPort } from '../utils/navigation/mainAppUrl/mainAppUrl'
import { readProjectConfig } from '../core/repositories/projectConfig/projectConfig'
import { createReviewServer } from './reviewPages/reviewServer/reviewServer'
import {
  createConversationRuntimeSupervisor,
  createRuntimeSupervisor,
} from './agents/runtimeRecovery/supervisor'
import { type FSWatcher } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Connect, Plugin, PreviewServer } from 'vite'
import { createApiEvents } from './apiEvents/apiEvents'
import {
  watchDevServerFeatures,
  watchPreviewFeatures,
} from './featureFileWatching/featureFileWatching'
import { createApiMiddleware } from './apiMiddleware/apiMiddleware'
import { createGlobalServices } from './globalServices/globalServices'
import { watchProjectFileEvents } from './projectFileEvents/projectFileEvents'
import { readHostToken } from './hostToken/readHostToken/readHostToken'
import { watchHostLifeline } from './hostLifeline/hostLifeline'
import { createAgentConversationSummaryReader } from '../core/agents/agentConversations/agentConversations'
import { localPortOf, readMainPreviewUrl } from '../core/repositories/portOwner/portOwner'
import type {
  AgentCenterApiOptions,
  RouteServices,
} from './api/routeContext/routeContext'

type PreviewApiOptions = {
  server: PreviewServer
  mount: (handle: Connect.NextHandleFunction) => unknown
}

const publishingHostToken = readHostToken().token
watchHostLifeline()

/** Points AGENT_CENTER_URL at the port the server listens on. */
const bindAgentCenterUrl = (options: {
  server: {
    address: () => string | { port: number } | null
    once: (event: 'listening', callback: () => void) => unknown
  } | null
  port?: number
}) => {
  const update = () => {
    const address = options.server?.address()
    const port = typeof address === 'object' && address ? address.port : options.port
    if (port) process.env.AGENT_CENTER_URL = `http://127.0.0.1:${port}`
  }
  update()
  options.server?.once('listening', update)
}

export function agentCenterApiPlugin(props: AgentCenterApiOptions): Plugin & {
  startPreview: (options: PreviewApiOptions) => void
} {
  const schemasPackageDirectory =
    props.schemasPackageDirectory ??
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages', 'schemas')
  const previews = createAgentPreviews()
  const workspaces = props.workspaces ?? createWorkspaceRoots({ root: props.root })
  const devServers = createDevServers({
    root: props.root,
    basePort: Number(new URL(props.mainAppUrl ?? 'http://127.0.0.1:8081').port) || 8081,
  })
  const defaultMainPreviewUrl = (): string => props.mainAppUrl ?? 'http://127.0.0.1:8081'
  const defaultMainPreviewPort = (): number =>
    localPortOf({ url: defaultMainPreviewUrl() }).port ?? 8081
  /** Main's preview address from preview.port, with a legacy local override as fallback. */
  const mainPreviewUrl = async (): Promise<string> => {
    const fallback = defaultMainPreviewUrl()
    const configured = (await readProjectConfig({ root: props.root })).config.preview
      ?.port
    if (configured) return applyPreviewPort({ url: fallback, port: configured })
    return (await readMainPreviewUrl({ root: props.root, fallback })).url
  }
  const runner = createRuntimeSupervisor({ root: props.root })
  const conversationRunner = createConversationRuntimeSupervisor({ root: props.root })
  const events = createApiEvents()
  const { broadcast, scheduleBroadcast } = events
  const globalServices = createGlobalServices({ broadcast })
  let reviewServerInstance: ReturnType<typeof createReviewServer> | undefined
  const services: RouteServices = {
    options: props,
    schemasPackageDirectory,
    previews,
    workspaces,
    devServers,
    defaultMainPreviewUrl,
    defaultMainPreviewPort,
    mainPreviewUrl,
    runner,
    homeGlobalScope: process.env.AGENT_CENTER_PROVIDER_SCOPE === 'global',
    conversationRunner,
    conversationSummaries: createAgentConversationSummaryReader({ root: props.root }),
    reviewServer: () =>
      (reviewServerInstance ??= createReviewServer({
        root: props.root,
        origin: process.env.VITE_APP_URL,
      })),
    clients: events.clients,
    broadcast,
    scheduleBroadcast,
    publishingHostToken,
  }
  let watcher: FSWatcher | null = null
  let projectFiles: { close: () => void } | null = null
  const watchProjectFiles = (activityChanged: (path: string) => void): void => {
    projectFiles?.close()
    projectFiles = watchProjectFileEvents({
      root: props.root,
      broadcast,
      activityChanged,
    })
  }
  const closeWatcher = (): void => {
    watcher?.close()
    watcher = null
    projectFiles?.close()
    projectFiles = null
    globalServices.closeWatcher()
    events.close()
  }
  const closeServices = (): void => {
    closeWatcher()
    previews.close()
    devServers.close()
    runner.close()
    conversationRunner.close()
    globalServices.close()
  }
  const attach = (mount: PreviewApiOptions['mount']): void => {
    mount(createApiMiddleware({ services, globalServices }))
  }

  const startPreview = (options: PreviewApiOptions): void => {
    bindAgentCenterUrl({
      server: options.server.httpServer,
      port: options.server.config.preview.port,
    })
    attach(options.mount)
    void convertProjectSettings({ root: props.root })
    const activityReconciliation = scheduleActivityReconciliation({
      root: props.root,
      initialDelayMs: 750,
    })
    watchProjectFiles(activityReconciliation.changed)
    let closed = false
    void watchPreviewFeatures({
      root: props.root,
      schemasPackageDirectory,
      scheduleBroadcast,
      activityChanged: activityReconciliation.changed,
      isClosed: () => closed,
    })
      .then((watching) => {
        if (closed) watching.watcher?.close()
        else watcher = watching.watcher
      })
      .catch(() => undefined)
    options.server.httpServer.on('close', () => {
      closed = true
      activityReconciliation.stop()
      closeServices()
    })
  }
  return {
    name: 'agent-center-api',
    // Vite has set NODE_ENV by now; what the server starts gets the host's.
    configResolved() {
      restoreHostNodeEnv({ env: process.env })
    },
    async configureServer(server) {
      bindAgentCenterUrl({ server: server.httpServer, port: server.config.server.port })
      attach((handle) => server.middlewares.use(handle))
      void convertProjectSettings({ root: props.root })
      const activityReconciliation = scheduleActivityReconciliation({ root: props.root })
      await watchDevServerFeatures({
        root: props.root,
        schemasPackageDirectory,
        scheduleBroadcast,
        activityChanged: activityReconciliation.changed,
        watcher: server.watcher,
      })
      watchProjectFiles(activityReconciliation.changed)
      server.httpServer?.on('close', () => {
        activityReconciliation.stop()
        closeServices()
      })
    },
    startPreview,
    configurePreviewServer(server) {
      startPreview({ server, mount: (handle) => server.middlewares.use(handle) })
    },
  }
}
