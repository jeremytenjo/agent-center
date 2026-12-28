import { projectDataDirectory } from '../../core/storage/projectDataDirectory/projectDataDirectory'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { ERROR_CODES, AgentCenterError } from '../../core/errors/AgentCenterError'
import { linkWorkspaceDependencies } from '../../core/repositories/workspaceDependencies/workspaceDependencies'
import { createEditorHelper } from '../inspector/createEditorHelper/createEditorHelper'
import {
  devServerAlive,
  isPortFree,
  readDevServerLog,
  responds,
  spawnDevServerSupervisor,
  stopDevServerProcess,
  type DevServer,
} from './utils/devServerProcess/devServerProcess'
import {
  readSavedDevServers,
  saveDevServers,
} from './utils/devServerRegistry/devServerRegistry'

export type DevServerStatus = 'starting' | 'running' | 'stopped' | 'error'
export type DevServerView = {
  workspaceId: string
  status: DevServerStatus
  port: number
  url: string
  startedAt: number | null
  message: string | null
  log: string
}

type StartInput = {
  workspaceId: string
  root: string
  name: string
  agentCenterUrl?: string
}

const probeInterval = 700
const probeTimeout = 150_000

const snapshot = (server: DevServer): DevServerView => ({
  workspaceId: server.workspaceId,
  status: server.status,
  port: server.port,
  url: server.url,
  startedAt: server.startedAt,
  message: server.message,
  log: server.log,
})

export function createDevServers(props: { root: string; basePort: number }) {
  const editorHelper = createEditorHelper()
  const servers = new Map<string, DevServer>()
  const pending = new Map<string, Promise<DevServerView>>()
  let allocation: Promise<void> = Promise.resolve()
  const directory = join(projectDataDirectory({ root: props.root }), 'dev-servers')
  const persist = (): void =>
    saveDevServers({ directory, servers: [...servers.values()] })
  const view = (server: DevServer): DevServerView => {
    if (readDevServerLog(server).portChanged) persist()
    if (
      (server.status === 'running' || server.status === 'starting') &&
      server.pid &&
      !devServerAlive(server)
    ) {
      server.status = 'error'
      server.message = 'The dev server process stopped. Start it again to recover.'
      persist()
    }
    return snapshot(server)
  }
  const scheduleProbe = (server: DevServer): void =>
    probeUntilReady({ server, view, persist })
  readSavedDevServers({ directory }).forEach((server) => {
    servers.set(server.workspaceId, server)
    if (devServerAlive(server)) {
      scheduleProbe(server)
    } else {
      server.status = 'error'
      server.message =
        'The previous dev server is no longer running. Start it again to recover.'
    }
  })
  /** Reserves the first free port after the base port, one start at a time. */
  const reserveServer = (input: StartInput): Promise<DevServer> => {
    const reserved = allocation.then(async () => {
      const port = await freeDevServerPort({ basePort: props.basePort, servers })
      const server: DevServer = {
        workspaceId: input.workspaceId,
        root: input.root,
        port,
        url: `http://127.0.0.1:${port}`,
        status: 'starting',
        startedAt: Date.now(),
        message: null,
        log: '',
      }
      servers.set(input.workspaceId, server)
      return server
    })
    allocation = reserved.then(
      () => undefined,
      () => undefined,
    )
    return reserved
  }
  const launch = async (input: StartInput): Promise<DevServerView> => {
    const server = await reserveServer(input)
    const script = await readDevScript(input.root)
    if (!script) {
      server.status = 'error'
      server.message = 'This workspace has no dev script in package.json.'
      return view(server)
    }
    await linkWorkspaceDependencies({ root: props.root, workspace: input.root })
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const marker = `ac-dev-${randomUUID().replaceAll('-', '')}`
    const logPath = join(
      directory,
      `${createHash('sha256').update(input.workspaceId).digest('hex')}.log`,
    )
    spawnDevServerSupervisor({
      server: Object.assign(server, { marker, logPath }),
      script,
      env: {
        ...process.env,
        ...(input.agentCenterUrl
          ? {
              CODE_EDITOR: editorHelper.path,
              AGENT_CENTER_INSPECTOR_URL: input.agentCenterUrl,
            }
          : {}),
      },
    })
    persist()
    scheduleProbe(server)
    return snapshot(server)
  }
  const start = async (input: StartInput): Promise<DevServerView> => {
    const existing = servers.get(input.workspaceId)
    if (existing && ['starting', 'running'].includes(view(existing).status))
      return view(existing)
    if (existing) stopDevServerProcess(existing)
    const inFlight = pending.get(input.workspaceId)
    if (inFlight) return inFlight
    const run = launch(input)
    pending.set(input.workspaceId, run)
    try {
      return await run
    } catch (error) {
      const server = servers.get(input.workspaceId)
      if (server) {
        server.status = 'error'
        server.message = error instanceof Error ? error.message : String(error)
      }
      throw error
    } finally {
      pending.delete(input.workspaceId)
    }
  }
  const stop = async (workspaceId: string): Promise<DevServerView | null> => {
    const server = servers.get(workspaceId)
    if (!server) return null
    if (server.probe) clearTimeout(server.probe)
    stopDevServerProcess(server)
    server.status = 'stopped'
    server.message = null
    persist()
    return view(server)
  }
  return {
    start,
    stop,
    get: (workspaceId: string): DevServerView | null => {
      const server = servers.get(workspaceId)
      return server ? view(server) : null
    },
    views: (): DevServerView[] => [...servers.values()].map((server) => view(server)),
    close: (): void => {
      servers.forEach((server) => {
        if (server.probe) clearTimeout(server.probe)
      })
      servers.clear()
    },
  }
}

/** Polls a starting server until it answers, stops, or the timeout passes. */
function probeUntilReady(props: {
  server: DevServer
  view: (server: DevServer) => DevServerView
  persist: () => void
}): void {
  const { server, view, persist } = props
  const deadline = Date.now() + probeTimeout
  const probe = async (): Promise<void> => {
    server.probe = undefined
    if (server.status !== 'starting') return
    view(server)
    if (server.status !== 'starting') return
    if (await responds(server.url)) {
      server.status = 'running'
      server.message = null
      persist()
      return
    }
    if (Date.now() > deadline) {
      server.status = 'error'
      server.message = `The dev server did not respond on ${server.url}.`
      return
    }
    server.probe = setTimeout(() => void probe(), probeInterval)
  }
  server.probe = setTimeout(() => void probe(), probeInterval)
}

/** The first port after the base port that no server holds and nothing listens on. */
async function freeDevServerPort(props: {
  basePort: number
  servers: Map<string, DevServer>
}): Promise<number> {
  let port = props.basePort + 1
  const used = new Set(
    [...props.servers.values()]
      .filter((item) => item.status === 'running' || item.status === 'starting')
      .map((item) => item.port),
  )
  while (port <= props.basePort + 60 && (used.has(port) || !(await isPortFree(port))))
    port++
  if (port > props.basePort + 60)
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: `No free port is available next to ${props.basePort}.`,
    })
  return port
}

/** The workspace's trimmed dev script, if its package.json has one. */
async function readDevScript(root: string): Promise<string | null> {
  try {
    const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
    if (typeof manifest.scripts?.dev === 'string')
      return manifest.scripts.dev.trim() || null
  } catch {
    /* Missing package or dev script. */
  }
  return null
}

export type DevServers = ReturnType<typeof createDevServers>
