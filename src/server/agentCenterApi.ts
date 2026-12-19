import { schedulePublishingWorker } from '../modules/content/core'
import { scheduleActivityReconciliation } from '../core/activity/reconcileActivity/reconcileActivity'
import { createAgentPreviews } from './agents/agentPreviews/agentPreviews'
import { createDevServers } from './workspaces/devServers'
import { createWorkspaceRoots } from './workspaces/workspaceRoots'
import { applyPreviewPort } from '../lib/mainAppUrl/mainAppUrl'
import {
  clearProjectConfigCache,
  readProjectConfig,
} from '../core/repositories/projectConfig/projectConfig'
import { resolveFeaturesRoot } from '../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { ensureProjectSchemaPackage } from '../core/repositories/projectSchemaPackage/projectSchemaPackage'
import { createReviewServer } from './reviewPages/reviewServer/reviewServer'
import {
  createConversationRuntimeSupervisor,
  createRuntimeSupervisor,
} from './agents/runtimeRecovery/supervisor'
import { watch, type FSWatcher } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Connect, Plugin, PreviewServer } from 'vite'

import { createProjectFileWatcher } from './projectFileWatcher/projectFileWatcher'
import { readHostToken } from './hostToken/readHostToken/readHostToken'
import { HANDOFF_CHANGE_SIGNAL_PATH } from '../modules/handoffs/core'
import { announceHandoffChangeSignal } from '../modules/handoffs/server'
import {
  globalProviderRoot,
  resolveProviderRoot,
} from '../core/agents/providerSource/providerSource'
import { createAgentConversationSummaryReader } from '../core/agents/agentConversations/agentConversations'
import { localPortOf, readMainPreviewUrl } from '../core/repositories/portOwner/portOwner'

import { sendJson, sendError } from './api/http/http'
import {
  dispatchRoutes,
  type AgentCenterApiOptions,
  type ApiBroadcastEvent,
} from './api/routeContext/routeContext'
import { apiRoutes } from './api/apiRoutes/apiRoutes'

type PreviewApiOptions = {
  server: PreviewServer
  mount: (handle: Connect.NextHandleFunction) => unknown
}

const publishingHostToken = readHostToken().token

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
  /** The projects screen manages only the Agent Center global provider accounts. */
  const homeGlobalScope = process.env.AGENT_CENTER_PROVIDER_SCOPE === 'global'
  const conversationRunner = createConversationRuntimeSupervisor({ root: props.root })
  const conversationSummaries = createAgentConversationSummaryReader({ root: props.root })
  let globalServices: {
    root: string
    workspaces: ReturnType<typeof createWorkspaceRoots>
    conversationRunner: ReturnType<typeof createConversationRuntimeSupervisor>
    conversationSummaries: ReturnType<typeof createAgentConversationSummaryReader>
    watcher: FSWatcher | null
  } | null = null
  const resolveGlobalServices = (globalRoot: string) => {
    if (globalServices && globalServices.root === globalRoot) return globalServices
    globalServices?.watcher?.close()
    globalServices?.conversationRunner.close()
    let globalWatcher: FSWatcher | null = null
    try {
      const globalStateDir = resolve(globalRoot, '.agent-center')
      globalWatcher = watch(globalStateDir, { recursive: true }, (_event, filename) => {
        if (!filename) return
        const normalized = filename.replaceAll('\\', '/')
        if (normalized.startsWith('conversations/')) {
          broadcast({
            type: 'agent-conversations-changed',
            at: new Date().toISOString(),
          })
        } else if (normalized === 'jobs.json' || normalized.startsWith('jobs/')) {
          broadcast({ type: 'jobs-changed', at: new Date().toISOString() })
        }
      })
      globalWatcher.on('error', () => undefined)
    } catch {
      globalWatcher = null
    }
    globalServices = {
      root: globalRoot,
      workspaces: createWorkspaceRoots({ root: globalRoot }),
      conversationRunner: createConversationRuntimeSupervisor({ root: globalRoot }),
      conversationSummaries: createAgentConversationSummaryReader({ root: globalRoot }),
      watcher: globalWatcher,
    }
    return globalServices
  }
  let reviewServerInstance: ReturnType<typeof createReviewServer> | undefined
  const reviewServer = (): ReturnType<typeof createReviewServer> =>
    (reviewServerInstance ??= createReviewServer({
      root: props.root,
      origin: process.env.VITE_APP_URL,
    }))
  const clients = new Set<ServerResponse>()
  let watcher: FSWatcher | null = null
  let debounce: NodeJS.Timeout | null = null

  const broadcast = (event: ApiBroadcastEvent): void => {
    const payload = `data: ${JSON.stringify(event)}\n\n`
    for (const client of clients) {
      try {
        client.write(payload)
      } catch {
        clients.delete(client)
      }
    }
  }

  // Every path that changed since the last broadcast. Changes are merged into
  // one event, and its paths let a page refetch only for its own feature.
  const pendingPaths = new Set<string>()
  let pendingSince = 0
  const scheduleBroadcast = (path: string): void => {
    if (path.includes('.agent-center/state.lock') || path.endsWith('.tmp')) return
    if (pendingPaths.size === 0) pendingSince = Date.now()
    pendingPaths.add(path)
    if (debounce) clearTimeout(debounce)
    // Wait for writes to settle, but never longer than a second, so a stream
    // of writes from a busy agent still reaches the UI.
    const waited = Date.now() - pendingSince
    debounce = setTimeout(
      () => {
        debounce = null
        const paths = [...pendingPaths]
        pendingPaths.clear()
        broadcast({
          type: 'features-changed',
          path,
          paths,
          at: new Date().toISOString(),
        })
      },
      Math.max(0, Math.min(120, 1000 - waited)),
    )
  }

  // Files changed outside Agent Center reach the open editors, the Files tree,
  // and Source control. A separate event type, so feature pages do not refetch
  // on every file an agent writes.
  let projectFiles: { close: () => void } | null = null
  const watchProjectFiles = (activityChanged: (path: string) => void): void => {
    projectFiles?.close()
    projectFiles = createProjectFileWatcher({
      root: props.root,
      onChange: (change) => {
        const conversationChanged = change.paths.some((path) =>
          /^\.agent-center\/(conversations(?:\/[^/]+\.json)?|agent-types\.json)$/.test(
            path,
          ),
        )
        if (conversationChanged)
          broadcast({ type: 'agent-conversations-changed', at: new Date().toISOString() })
        if (change.paths.includes(HANDOFF_CHANGE_SIGNAL_PATH))
          void announceHandoffChangeSignal({ root: props.root, broadcast }).catch(
            () => undefined,
          )
        const paths = change.paths.filter(
          (path) =>
            !/^\.agent-center\/(conversations(?:\/|$)|agent-types\.json$|handoffs\/)/.test(
              path,
            ),
        )
        if (
          paths.some((path) => path.endsWith('agent-center.config.ts')) ||
          change.structural
        )
          clearProjectConfigCache({ root: props.root })
        if (paths.length === 0) return
        paths
          .filter(
            (path) =>
              !path.startsWith('.agent-center/') &&
              /(?:^|\/)content(?:\/|$)|(?:^|\/)agent-center\.config\.ts$/.test(path),
          )
          .forEach((path) => activityChanged(resolve(props.root, path)))
        broadcast({
          type: 'project-files-changed',
          paths,
          structural: change.structural,
          at: new Date().toISOString(),
        })
      },
    })
  }

  const closeWatcher = (): void => {
    watcher?.close()
    watcher = null
    projectFiles?.close()
    projectFiles = null
    globalServices?.watcher?.close()
    if (globalServices) globalServices.watcher = null
    if (debounce) clearTimeout(debounce)
    debounce = null
    pendingPaths.clear()
  }

  const attach = (mount: PreviewApiOptions['mount']): void => {
    mount(async (request, response, next) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')

      if (!url.pathname.startsWith('/api/')) {
        next()
        return
      }
      // Outside the desktop app the API is a local tool with no cookie auth, so
      // it reflects any origin.
      if (
        process.env.AGENT_CENTER_DESKTOP === '1' &&
        request.headers.origin &&
        request.headers.origin !== `http://${request.headers.host}`
      ) {
        response.statusCode = 403
        response.end('Cross-origin requests are not allowed.')
        return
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
        return
      }

      // Project panels (files, source control, npm scripts, terminal) follow the
      // workspace the client selected. Agent Center data stays canonical.
      const requestedWorkspace =
        url.searchParams.get('workspace') ??
        (typeof request.headers['x-ac-workspace'] === 'string'
          ? request.headers['x-ac-workspace']
          : null)
      let activeProjectRoot: Promise<string> | null = null
      const projectRoot = (): Promise<string> =>
        (activeProjectRoot ??= workspaces.resolveRoot(requestedWorkspace))

      // Provider requests use the Agent Center global accounts on the projects
      // screen, or when the Agent Center settings page asks for them.
      const isGlobalJobsRoute =
        url.pathname === '/api/jobs' || url.pathname.startsWith('/api/jobs/')
      const requestedGlobalScope =
        url.searchParams.get('scope') === 'global' || isGlobalJobsRoute
      const globalRoot = globalProviderRoot().root
      const globalScope =
        (homeGlobalScope ||
          requestedGlobalScope ||
          request.headers['x-ac-provider-scope'] === 'global') &&
        globalRoot
      const modelRoot = globalScope || props.root
      /** Agent types edit Agent Center settings in global scope, else this project. */
      const typeLayer = globalScope ? ('global' as const) : ('project' as const)
      /** The root that owns the provider sign-ins this request uses. */
      const accountRoot = (): string =>
        resolveProviderRoot({ root: modelRoot }).providerRoot

      // Personal Assistant (sidebar chat + jobs) always operates on the global
      // root so project sidebars stay synced with the root Personal Assistant page.
      const useGlobalRuntime =
        requestedGlobalScope && Boolean(globalRoot) && globalRoot !== props.root
      const activeGlobal =
        useGlobalRuntime && globalRoot ? resolveGlobalServices(globalRoot) : null

      try {
        const { handled } = await dispatchRoutes({
          routes: apiRoutes,
          context: {
            options: activeGlobal ? { ...props, root: activeGlobal.root } : props,
            schemasPackageDirectory,
            previews,
            workspaces: activeGlobal ? activeGlobal.workspaces : workspaces,
            devServers,
            defaultMainPreviewUrl,
            defaultMainPreviewPort,
            mainPreviewUrl,
            runner,
            homeGlobalScope,
            conversationRunner: activeGlobal
              ? activeGlobal.conversationRunner
              : conversationRunner,
            conversationSummaries: activeGlobal
              ? activeGlobal.conversationSummaries
              : conversationSummaries,
            reviewServer,
            clients,
            broadcast,
            scheduleBroadcast,
            publishingHostToken,
            request,
            response,
            url,
            requestedWorkspace,
            projectRoot,
            globalScope,
            modelRoot,
            typeLayer,
            accountRoot,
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
    })
  }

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
  const startPreview = (options: PreviewApiOptions): void => {
    bindAgentCenterUrl({
      server: options.server.httpServer,
      port: options.server.config.preview.port,
    })
    attach(options.mount)
    const publishing = schedulePublishingWorker({ root: props.root })
    const activityReconciliation = scheduleActivityReconciliation({
      root: props.root,
      initialDelayMs: 750,
    })
    watchProjectFiles(activityReconciliation.changed)
    let closed = false
    void (async () => {
      const resolved = await resolveFeaturesRoot({ root: props.root }).catch(() => null)
      if (closed || !resolved) return
      const config = await readProjectConfig({ root: props.root }).catch(() => null)
      await ensureProjectSchemaPackage({
        root: props.root,
        configFile: config?.file ? resolve(props.root, config.file) : null,
        featuresDirectory: resolved.featuresRoot,
        sourceDirectory: schemasPackageDirectory,
      }).catch(() => null)
      const info = await stat(resolved.featuresRoot).catch(() => null)
      if (closed || !info?.isDirectory()) return
      watcher = watch(resolved.featuresRoot, { recursive: true }, (_event, filename) => {
        if (!filename) return
        scheduleBroadcast(filename)
        activityReconciliation.changed(resolve(resolved.featuresRoot, filename))
      })
      watcher.on('error', () => undefined)
    })().catch(() => undefined)
    options.server.httpServer.on('close', () => {
      closed = true
      publishing.stop()
      activityReconciliation.stop()
      closeWatcher()
      previews.close()
      devServers.close()
      runner.close()
      conversationRunner.close()
      globalServices?.conversationRunner.close()
    })
  }
  return {
    name: 'agent-center-api',
    async configureServer(server) {
      bindAgentCenterUrl({ server: server.httpServer, port: server.config.server.port })
      attach((handle) => server.middlewares.use(handle))
      const publishing = schedulePublishingWorker({ root: props.root })
      const activityReconciliation = scheduleActivityReconciliation({ root: props.root })
      const resolved = await resolveFeaturesRoot({ root: props.root }).catch(() => null)
      const featuresRoot = resolved?.featuresRoot
      const config = await readProjectConfig({ root: props.root }).catch(() => null)
      const configFile = config?.file
      const configPath = configFile
        ? await realpath(resolve(props.root, configFile)).catch(() =>
            resolve(props.root, configFile),
          )
        : undefined
      await ensureProjectSchemaPackage({
        root: props.root,
        configFile: configPath ?? null,
        featuresDirectory: resolved?.featuresRoot ?? null,
        sourceDirectory: schemasPackageDirectory,
      }).catch(() => null)
      const conversationDirectory = resolve(props.root, '.agent-center/conversations')
      server.watcher.add(conversationDirectory)
      if (featuresRoot) server.watcher.add(featuresRoot)
      if (configPath) server.watcher.add(configPath)
      const onChange = (path: string): void => {
        const normalized = resolve(path)
        if (
          (normalized.startsWith(`${conversationDirectory}${sep}`) &&
            normalized.endsWith('.json')) ||
          (featuresRoot &&
            normalized.startsWith(`${featuresRoot}${sep}`) &&
            (normalized.endsWith(`${sep}state.json`) || normalized.endsWith('.ts')))
        )
          activityReconciliation.changed(normalized)
        if (configPath && normalized === configPath) {
          clearProjectConfigCache({ root: props.root })
          scheduleBroadcast(path)
          return
        }
        if (
          featuresRoot &&
          (normalized === featuresRoot || normalized.startsWith(`${featuresRoot}${sep}`))
        )
          scheduleBroadcast(path)
      }
      server.watcher.on('all', (_event, path) => onChange(path))
      watchProjectFiles(activityReconciliation.changed)
      server.httpServer?.on('close', () => {
        publishing.stop()
        activityReconciliation.stop()
        closeWatcher()
        previews.close()
        devServers.close()
        runner.close()
        conversationRunner.close()
        globalServices?.conversationRunner.close()
      })
    },
    startPreview,
    configurePreviewServer(server) {
      startPreview({ server, mount: (handle) => server.middlewares.use(handle) })
    },
  }
}
