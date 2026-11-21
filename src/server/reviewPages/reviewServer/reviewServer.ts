import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { createConnection } from 'node:net'
import { resolve } from 'node:path'

type ReviewServerOptions = {
  root: string
  origin?: string
  timeoutMs?: number
  probe?: () => Promise<'ready' | 'absent' | 'starting' | 'conflict'>
  start?: () => ChildProcess
}

export function createReviewServer(props: ReviewServerOptions) {
  const origin = new URL(props.origin ?? 'http://localhost:8081')
  if (
    origin.protocol !== 'http:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  ) {
    throw new Error('The review app URL must be a local HTTP origin.')
  }
  const port = Number(origin.port || 80)
  const probeOrigin = new URL(origin.origin)
  if (probeOrigin.hostname === 'localhost') probeOrigin.hostname = '127.0.0.1'
  let pending: Promise<{ origin: string; started: boolean }> | undefined
  let owned: ChildProcess | undefined
  const isPortOpen = (): Promise<boolean> =>
    new Promise((resolveResult) => {
      const socket = createConnection({
        host: probeOrigin.hostname === '[::1]' ? '::1' : probeOrigin.hostname,
        port,
      })
      socket.setTimeout(1000)
      socket.once('connect', () => {
        socket.destroy()
        resolveResult(true)
      })
      socket.once('error', () => resolveResult(false))
      socket.once('timeout', () => {
        socket.destroy()
        resolveResult(false)
      })
    })
  const belongsToRepository = (): boolean => {
    const portOwners = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], {
      encoding: 'utf8',
      timeout: 3000,
    })
    if (portOwners.status !== 0) return false
    const pids = portOwners.stdout
      .trim()
      .split(/\s+/)
      .filter((pid) => /^\d+$/.test(pid))
    if (pids.length === 0) return false
    return pids.every((pid) => {
      const cwd = spawnSync('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'], {
        encoding: 'utf8',
        timeout: 3000,
      })
      const path = cwd.stdout
        .split('\n')
        .find((line) => line.startsWith('n'))
        ?.slice(1)
      try {
        return Boolean(path && realpathSync(path) === realpathSync(props.root))
      } catch {
        return false
      }
    })
  }
  const probe =
    props.probe ??
    (async () => {
      if (!(await isPortOpen())) return 'absent' as const
      const matchesRepository = belongsToRepository()
      if (!matchesRepository) return 'conflict' as const
      try {
        const response = await fetch(new URL('/status', probeOrigin), {
          signal: AbortSignal.timeout(2000),
        })
        if (
          response.ok &&
          (await response.text()).trim() === 'packager-status:running' &&
          matchesRepository
        )
          return 'ready' as const
      } catch {
        /* A server in this repository may still be starting. */
      }
      return 'starting' as const
    })
  const start =
    props.start ??
    (() =>
      spawn(
        process.execPath,
        [
          resolve(props.root, 'node_modules/expo/bin/cli'),
          'start',
          '--web',
          '--port',
          String(port),
        ],
        { cwd: props.root, stdio: 'ignore', env: process.env },
      ))
  return {
    ensureReady: async (): Promise<{ origin: string; started: boolean }> => {
      if (pending) return pending
      pending = (async () => {
        const status = await probe()
        if (status === 'ready') return { origin: origin.origin, started: false }
        if (status === 'conflict')
          throw new Error(
            `Port ${port} is occupied by an unrecognized service. Stop it or configure the correct local app URL.`,
          )
        const child = status === 'absent' ? start() : undefined
        if (child) owned = child
        let failure: string | undefined
        child?.once('error', () => {
          failure = 'Could not start the Expo development server.'
        })
        child?.once('exit', (code) => {
          if (owned === child) {
            owned = undefined
          }
          failure = `Expo development server exited${code === null ? '.' : ` with code ${code}.`}`
        })
        const deadline = Date.now() + (props.timeoutMs ?? 60000)
        while (Date.now() < deadline) {
          if (failure) throw new Error(failure)
          const next = await probe()
          if (next === 'ready') {
            return { origin: origin.origin, started: Boolean(child) }
          }
          if (next === 'conflict') {
            child?.kill()
            throw new Error(`Port ${port} is occupied by an unrecognized service.`)
          }
          await new Promise((resolveWait) => setTimeout(resolveWait, 250))
        }
        child?.kill()
        throw new Error(
          'Expo did not become ready in time. Check its configuration and retry.',
        )
      })()
      try {
        return await pending
      } finally {
        pending = undefined
      }
    },
  }
}
