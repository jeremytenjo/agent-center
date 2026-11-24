import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  fstatSync,
  mkdirSync,
  openSync,
  readSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve, sep } from 'node:path'

import { ERROR_CODES, FeatureManagerError } from '../../core/errors/FeatureManagerError'
import { linkWorkspaceDependencies } from '../../core/repositories/workspaceDependencies/workspaceDependencies'
import { createEditorHelper } from '../inspector/createEditorHelper/createEditorHelper'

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
  pid?: number
  marker?: string
  logPath?: string
  probe?: ReturnType<typeof setTimeout>
}
type SavedServer = {
  workspaceId: string
  root: string
  pid: number
  marker: string
  port: number
  startedAt: number
  logPath: string
}

const logLimit = 8000
const probeInterval = 700
const probeTimeout = 150_000
const namesItsOwnPort = (script: string): boolean =>
  /(^|\s)(--port(=|\s)|-p\s)/.test(script)
const isPortFree = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const server = createServer()
    server.unref()
    server.once('error', () => done(false))
    server.listen({ port, host: '127.0.0.1' }, () => server.close(() => done(true)))
  })
const responds = async (url: string): Promise<boolean> => {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1200), redirect: 'manual' })
    return true
  } catch {
    return false
  }
}
// The supervisor is a detached Node process with its output connected to a file,
// not the API server. It retries scripts that reject the conventional --port flag.
const supervisor = `
const {spawn} = require('node:child_process');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const port = process.env.PORT;
const started = Date.now();
function run(withPort) {
  const args = withPort ? ['run','dev','--','--port',port] : ['run','dev'];
  console.log('$ npm ' + args.join(' '));
  const child = spawn(npm, args, {stdio:'inherit', env:process.env, shell:process.platform === 'win32'});
  child.on('error', error => { console.error(error.message); process.exitCode = 1; });
  child.on('exit', (code, signal) => {
    if (withPort && code !== 0 && !signal && Date.now() - started < 6000) {
      console.log('# Retrying without --port; the script reads PORT instead.'); run(false); return;
    }
    process.exitCode = code || (signal ? 1 : 0);
  });
}
run(process.env.AC_DEV_PORT_ARG === '1');
`

export function createDevServers(props: { root: string; basePort: number }) {
  const editorHelper = createEditorHelper()
  const servers = new Map<string, DevServer>()
  const pending = new Map<string, Promise<DevServerView>>()
  let allocation: Promise<void> = Promise.resolve()
  const directory = join(props.root, '.feature-manager', 'dev-servers')
  const registry = join(directory, 'registry.json')
  const processAlive = (server: DevServer): boolean => {
    if (!server.pid || !server.marker) return false
    const result =
      process.platform === 'win32'
        ? spawnSync(
            'powershell.exe',
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              `(Get-CimInstance Win32_Process -Filter 'ProcessId = ${server.pid}').CommandLine`,
            ],
            { encoding: 'utf8', timeout: 3000 },
          )
        : spawnSync('ps', ['-p', String(server.pid), '-o', 'command='], {
            encoding: 'utf8',
            timeout: 3000,
          })
    return result.status === 0 && result.stdout.includes(server.marker)
  }
  const stopProcess = (server: DevServer): void => {
    if (!server.pid || !processAlive(server)) return
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { timeout: 5000 })
      return
    }
    try {
      process.kill(-server.pid, 'SIGTERM')
    } catch {
      /* Already stopped. */
    }
  }
  const persist = (): void => {
    const records: SavedServer[] = [...servers.values()]
      .filter(
        (server) =>
          server.pid &&
          server.marker &&
          server.logPath &&
          server.startedAt &&
          (server.status === 'running' || server.status === 'starting'),
      )
      .map((server) => ({
        workspaceId: server.workspaceId,
        root: server.root,
        pid: server.pid!,
        marker: server.marker!,
        port: server.port,
        startedAt: server.startedAt!,
        logPath: server.logPath!,
      }))
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const temporary = `${registry}.${randomUUID()}.tmp`
    writeFileSync(temporary, JSON.stringify(records), { mode: 0o600 })
    renameSync(temporary, registry)
  }
  const updateLog = (server: DevServer): void => {
    if (!server.logPath) return
    try {
      const fd = openSync(server.logPath, 'r')
      try {
        const size = fstatSync(fd).size
        const buffer = Buffer.alloc(Math.min(size, logLimit))
        const read = readSync(
          fd,
          buffer,
          0,
          buffer.length,
          Math.max(0, size - buffer.length),
        )
        server.log = buffer.subarray(0, read).toString('utf8')
      } finally {
        closeSync(fd)
      }
      const matches = [
        ...server.log.matchAll(
          /https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d{2,5})/g,
        ),
      ]
      const port = Number(matches.at(-1)?.[1])
      if (port > 0 && port <= 65535 && port !== server.port) {
        server.port = port
        server.url = `http://127.0.0.1:${port}`
        persist()
      }
    } catch {
      /* The log may not exist until the supervisor starts. */
    }
  }
  const view = (server: DevServer): DevServerView => {
    updateLog(server)
    if (
      (server.status === 'running' || server.status === 'starting') &&
      server.pid &&
      !processAlive(server)
    ) {
      server.status = 'error'
      server.message = 'The dev server process stopped. Start it again to recover.'
      persist()
    }
    return {
      workspaceId: server.workspaceId,
      status: server.status,
      port: server.port,
      url: server.url,
      startedAt: server.startedAt,
      message: server.message,
      log: server.log,
    }
  }
  const scheduleProbe = (server: DevServer): void => {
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
  try {
    const records: unknown = JSON.parse(readFileSync(registry, 'utf8'))
    if (Array.isArray(records))
      records.forEach((record: SavedServer) => {
        if (
          !record ||
          typeof record.workspaceId !== 'string' ||
          typeof record.root !== 'string' ||
          !Number.isInteger(record.pid) ||
          record.pid < 2 ||
          typeof record.marker !== 'string' ||
          !/^ac-dev-[a-f0-9]{32}$/.test(record.marker) ||
          !Number.isInteger(record.port) ||
          record.port < 1 ||
          record.port > 65535 ||
          typeof record.logPath !== 'string' ||
          !resolve(record.logPath).startsWith(`${resolve(directory)}${sep}`)
        )
          return
        const server: DevServer = {
          ...record,
          status: 'starting',
          url: `http://127.0.0.1:${record.port}`,
          message: null,
          log: '',
        }
        servers.set(server.workspaceId, server)
        if (processAlive(server)) {
          scheduleProbe(server)
        } else {
          server.status = 'error'
          server.message =
            'The previous dev server is no longer running. Start it again to recover.'
        }
      })
  } catch {
    /* Missing or invalid records leave processes untouched. */
  }
  const get = (workspaceId: string): DevServerView | null => {
    const server = servers.get(workspaceId)
    return server ? view(server) : null
  }
  const views = (): DevServerView[] => [...servers.values()].map((server) => view(server))
  const start = async (input: {
    workspaceId: string
    root: string
    name: string
    agentCenterUrl?: string
  }): Promise<DevServerView> => {
    const existing = servers.get(input.workspaceId)
    if (existing && ['starting', 'running'].includes(view(existing).status))
      return view(existing)
    if (existing) stopProcess(existing)
    const inFlight = pending.get(input.workspaceId)
    if (inFlight) return inFlight
    const run = (async (): Promise<DevServerView> => {
      const reserved = allocation.then(async () => {
        let port = props.basePort + 1
        const used = new Set(
          [...servers.values()]
            .filter((item) => item.status === 'running' || item.status === 'starting')
            .map((item) => item.port),
        )
        while (
          port <= props.basePort + 60 &&
          (used.has(port) || !(await isPortFree(port)))
        )
          port++
        if (port > props.basePort + 60)
          throw new FeatureManagerError({
            code: ERROR_CODES.conflict,
            message: `No free port is available next to ${props.basePort}.`,
          })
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
      const server = await reserved
      const port = server.port
      let script: string | null = null
      try {
        const manifest = JSON.parse(
          await readFile(join(input.root, 'package.json'), 'utf8'),
        )
        if (typeof manifest.scripts?.dev === 'string')
          script = manifest.scripts.dev.trim()
      } catch {
        /* Missing package or dev script. */
      }
      if (!script) {
        server.status = 'error'
        server.message = 'This workspace has no dev script in package.json.'
        return view(server)
      }
      await linkWorkspaceDependencies({ root: props.root, workspace: input.root })
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      server.marker = `ac-dev-${randomUUID().replaceAll('-', '')}`
      server.logPath = join(
        directory,
        `${createHash('sha256').update(input.workspaceId).digest('hex')}.log`,
      )
      const fd = openSync(server.logPath, 'w', 0o600)
      try {
        const child = spawn(process.execPath, ['-e', supervisor, server.marker], {
          cwd: input.root,
          env: {
            ...process.env,
            PORT: String(port),
            BROWSER: 'none',
            AC_DEV_PORT_ARG: namesItsOwnPort(script) ? '0' : '1',
            ...(input.agentCenterUrl
              ? {
                  CODE_EDITOR: editorHelper.path,
                  AGENT_CENTER_INSPECTOR_URL: input.agentCenterUrl,
                }
              : {}),
          },
          detached: true,
          stdio: ['ignore', fd, fd],
        })
        child.on('error', (error) => {
          server.status = 'error'
          server.message = `The dev server could not start: ${error.message}`
        })
        if (!child.pid) throw new Error('The dev server supervisor could not start.')
        server.pid = child.pid
        child.unref()
      } finally {
        closeSync(fd)
      }
      persist()
      scheduleProbe(server)
      return {
        workspaceId: server.workspaceId,
        status: server.status,
        port: server.port,
        url: server.url,
        startedAt: server.startedAt,
        message: server.message,
        log: server.log,
      }
    })()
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
    stopProcess(server)
    server.status = 'stopped'
    server.message = null
    persist()
    return view(server)
  }
  const close = (): void => {
    servers.forEach((server) => {
      if (server.probe) clearTimeout(server.probe)
    })
    servers.clear()
  }
  return { start, stop, get, views, close }
}
export type DevServers = ReturnType<typeof createDevServers>
