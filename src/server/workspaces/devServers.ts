import { spawn, type ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'

import { ERROR_CODES, FeatureManagerError } from '../../core/errors/FeatureManagerError'
import { linkWorkspaceDependencies } from '../../core/repositories/workspaceDependencies/workspaceDependencies'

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

type DevServer = DevServerView & {
  root: string
  child?: ChildProcess
  stopRequested: boolean
  probe?: ReturnType<typeof setTimeout>
}

const logLimit = 8000
const probeInterval = 700
const probeTimeout = 150_000

const appendLog = (server: DevServer, chunk: string): void => {
  server.log = (server.log + chunk).slice(-logLimit)
}

/**
 * A script that already names its own port ignores a second `--port`, so it runs
 * as-is and the bound port is adopted from its output instead.
 */
const namesItsOwnPort = (script: string): boolean =>
  /(^|\s)(--port(=|\s)|-p\s)/.test(script)

/** A dev server prints its bound address; prefer it over the requested port. */
const adoptPort = (server: DevServer, chunk: string): void => {
  const match = chunk.match(/https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d{2,5})/)
  if (!match) return
  const port = Number(match[1])
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return
  if (port === server.port) return
  server.port = port
  server.url = `http://127.0.0.1:${port}`
}

const isPortFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const server = createServer()
    server.unref()
    server.once('error', () => resolve(false))
    server.listen({ port, host: '127.0.0.1' }, () => server.close(() => resolve(true)))
  })

const responds = async (url: string): Promise<boolean> => {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1200), redirect: 'manual' })
    return true
  } catch {
    return false
  }
}

const stopProcess = (child: ChildProcess): void => {
  if (!child.pid || child.exitCode !== null) return
  try {
    process.kill(process.platform === 'win32' ? child.pid : -child.pid, 'SIGTERM')
  } catch {
    /* The process already left. */
  }
}

/**
 * Runs one development server per selected worktree. Main keeps using the
 * development server the project already runs; every other workspace gets its
 * own port so its branch renders in the Browser panel without a restart.
 */
export function createDevServers(props: { root: string; basePort: number }) {
  const servers = new Map<string, DevServer>()
  const pending = new Map<string, Promise<DevServerView>>()

  const view = (server: DevServer): DevServerView => ({
    workspaceId: server.workspaceId,
    status: server.status,
    port: server.port,
    url: server.url,
    startedAt: server.startedAt,
    message: server.message,
    log: server.log,
  })

  const views = (): DevServerView[] => [...servers.values()].map((server) => view(server))

  const get = (workspaceId: string): DevServerView | null => {
    const server = servers.get(workspaceId)
    return server ? view(server) : null
  }

  const usedPorts = (): Set<number> =>
    new Set([...servers.values()].map((server) => server.port))

  const allocatePort = async (): Promise<number> => {
    const used = usedPorts()
    for (let port = props.basePort + 1; port <= props.basePort + 60; port++) {
      if (used.has(port)) continue
      if (await isPortFree(port)) return port
    }
    throw new FeatureManagerError({
      code: ERROR_CODES.conflict,
      message: `No free port is available next to ${props.basePort}.`,
    })
  }

  const readDevScript = async (root: string): Promise<string | null> => {
    try {
      const manifest: unknown = JSON.parse(
        await readFile(join(root, 'package.json'), 'utf8'),
      )
      const scripts =
        manifest && typeof manifest === 'object'
          ? (manifest as { scripts?: Record<string, unknown> }).scripts
          : undefined
      const dev = scripts?.dev
      return typeof dev === 'string' && dev.trim() ? dev.trim() : null
    } catch {
      return null
    }
  }

  const scheduleProbe = (server: DevServer): void => {
    const deadline = Date.now() + probeTimeout
    const probe = async (): Promise<void> => {
      server.probe = undefined
      if (server.status !== 'starting') return
      if (await responds(server.url)) {
        if (server.status !== 'starting') return
        server.status = 'running'
        server.message = null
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

  const start = async (input: {
    workspaceId: string
    root: string
    name: string
  }): Promise<DevServerView> => {
    const current = servers.get(input.workspaceId)
    if (current && (current.status === 'starting' || current.status === 'running'))
      return view(current)
    const inFlight = pending.get(input.workspaceId)
    if (inFlight) return inFlight

    const run = (async (): Promise<DevServerView> => {
      if (current?.child) stopProcess(current.child)
      if (current?.probe) clearTimeout(current.probe)

      const port = current?.port ?? (await allocatePort())
      const server: DevServer = {
        workspaceId: input.workspaceId,
        status: 'starting',
        port,
        url: `http://127.0.0.1:${port}`,
        startedAt: Date.now(),
        message: null,
        log: '',
        root: input.root,
        stopRequested: false,
      }
      servers.set(input.workspaceId, server)

      const script = await readDevScript(input.root)
      if (!script) {
        server.status = 'error'
        server.message = 'This workspace has no dev script in package.json.'
        return view(server)
      }
      await linkWorkspaceDependencies({ root: props.root, workspace: input.root })

      const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
      const launchedAt = server.startedAt ?? Date.now()
      const launch = (withPortArg: boolean): void => {
        const args = withPortArg
          ? ['run', 'dev', '--', '--port', String(server.port)]
          : ['run', 'dev']
        const child = spawn(npm, args, {
          cwd: input.root,
          env: {
            ...process.env,
            PORT: String(server.port),
            BROWSER: 'none',
          },
          detached: process.platform !== 'win32',
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        server.child = child
        appendLog(
          server,
          `# ${input.name}\n$ npm ${args.join(' ')}${
            namesItsOwnPort(script) ? ' (keeps the port from its own script)' : ''
          }\n`,
        )
        const onData = (chunk: Buffer): void => {
          const text = chunk.toString()
          appendLog(server, text)
          if (server.status === 'starting') adoptPort(server, text)
        }
        child.stdout?.on('data', onData)
        child.stderr?.on('data', onData)
        child.once('error', (error) => {
          server.status = 'error'
          server.message = `The dev server could not start: ${error.message}`
        })
        child.once('exit', (code, signal) => {
          if (server.probe) clearTimeout(server.probe)
          const ended = signal ? `signal ${signal}` : `code ${code ?? 0}`
          if (server.stopRequested) {
            server.status = 'stopped'
            server.message = null
            return
          }
          // Some scripts (react-scripts) reject an unknown --port flag but honor
          // PORT, so a quick failure earns one retry without the extra argument.
          const quick = Date.now() - launchedAt < 6_000
          if (withPortArg && quick && code !== 0) {
            appendLog(
              server,
              '\n# Retrying without --port; the script reads PORT instead.\n',
            )
            launch(false)
            scheduleProbe(server)
            return
          }
          server.status = 'error'
          const lastLine = server.log
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .pop()
          server.message = `The dev server exited with ${ended}.${lastLine ? ` ${lastLine.slice(0, 300)}` : ''}`
        })
      }
      launch(!namesItsOwnPort(script))
      scheduleProbe(server)
      return view(server)
    })()

    pending.set(input.workspaceId, run)
    try {
      return await run
    } finally {
      pending.delete(input.workspaceId)
    }
  }

  const stop = async (workspaceId: string): Promise<DevServerView | null> => {
    const server = servers.get(workspaceId)
    if (!server) return null
    server.stopRequested = true
    if (server.probe) clearTimeout(server.probe)
    server.probe = undefined
    if (server.child) stopProcess(server.child)
    server.status = 'stopped'
    server.message = null
    return view(server)
  }

  const close = (): void => {
    for (const server of servers.values()) {
      server.stopRequested = true
      if (server.probe) clearTimeout(server.probe)
      if (server.child) stopProcess(server.child)
    }
    servers.clear()
  }

  return { start, stop, get, views, close }
}

export type DevServers = ReturnType<typeof createDevServers>
