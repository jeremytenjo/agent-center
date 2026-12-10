import { execFile } from 'node:child_process'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { createConnection, createServer } from 'node:net'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'

import { runGit } from '../../git/runGit/runGit'
import { settingsRootFor } from '../../agents/providerSource/providerSource'

const run = promisify(execFile)

/** Who serves a local port, when the process and its folder can be found. */
export type PortOwner = { pid: number; path: string; name: string }

export type PortOwnership = {
  port: number
  /** True when a local server is accepting connections on this port. */
  listening: boolean
  /** null when no process listens or the system cannot say which one does. */
  owner: PortOwner | null
  /** True when the listener runs from this repository or one of its worktrees. */
  sameProject: boolean
}

const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]', '::1', '0.0.0.0'])

/** The port of a local http(s) address, or null for anything else. */
export function localPortOf(props: { url: string }): { port: number | null } {
  try {
    const url = new URL(props.url)
    if (!['http:', 'https:'].includes(url.protocol) || !localHosts.has(url.hostname))
      return { port: null }
    const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
    return { port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : null }
  } catch {
    return { port: null }
  }
}

/** Parses `lsof -F` output into its first value for a field. */
const lsofField = (output: string, field: string): string | null =>
  output
    .split('\n')
    .find((line) => line.startsWith(field))
    ?.slice(1) ?? null

async function listeningProcess(props: {
  port: number
}): Promise<{ pid: number; cwd: string } | null> {
  if (process.platform === 'win32') return null
  try {
    const listening = await run('lsof', [
      '-nP',
      `-iTCP:${props.port}`,
      '-sTCP:LISTEN',
      '-Fp',
    ])
    const pid = Number(lsofField(listening.stdout, 'p'))
    if (!Number.isInteger(pid) || pid <= 0) return null
    const cwd = lsofField(
      (await run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'])).stdout,
      'n',
    )
    return cwd && isAbsolute(cwd) ? { pid, cwd } : null
  } catch {
    return null
  }
}

/** The shared git directory of a checkout, which every worktree of it shares. */
async function gitCommonDir(props: { path: string }): Promise<string | null> {
  const result = await runGit({
    root: props.path,
    args: ['rev-parse', '--path-format=absolute', '--git-common-dir'],
  })
  return result.ok && result.stdout ? resolve(result.stdout) : null
}

const canConnect = (props: {
  host: string
  port: number
  timeoutMs: number
}): Promise<boolean> =>
  new Promise((done) => {
    let settled = false
    const finish = (connected: boolean): void => {
      if (settled) return
      settled = true
      socket.destroy()
      done(connected)
    }
    const socket = createConnection({ host: props.host, port: props.port })
    socket.setTimeout(props.timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })

/**
 * Checks whether anything is accepting TCP connections on a local port, over
 * either IPv4 or IPv6 loopback, without waiting for an HTTP response body.
 */
export async function isPortListening(props: {
  port: number
  timeoutMs?: number
}): Promise<{ listening: boolean }> {
  const timeoutMs = props.timeoutMs ?? 500
  const [ipv4, ipv6] = await Promise.all([
    canConnect({ host: '127.0.0.1', port: props.port, timeoutMs }),
    canConnect({ host: '::1', port: props.port, timeoutMs }),
  ])
  return { listening: ipv4 || ipv6 }
}

/**
 * Which project serves a local port. A listener from another repository means
 * the project's preview address shows someone else's app.
 */
export async function readPortOwnership(props: {
  root: string
  port: number
}): Promise<PortOwnership> {
  const [listener, probe] = await Promise.all([
    listeningProcess({ port: props.port }),
    isPortListening({ port: props.port }),
  ])
  const listening = Boolean(listener) || probe.listening
  if (!listener) return { port: props.port, listening, owner: null, sameProject: false }
  const [ownerGit, projectGit] = await Promise.all([
    gitCommonDir({ path: listener.cwd }),
    gitCommonDir({ path: props.root }),
  ])
  const resolvedRoot = resolve(props.root)
  const resolvedOwner = resolve(listener.cwd)
  const sameProject =
    ownerGit && projectGit
      ? ownerGit === projectGit
      : resolvedOwner === resolvedRoot ||
        resolvedOwner.startsWith(`${resolvedRoot}${sep}`)
  // Name the repository, not a subfolder the server happened to start in.
  const name =
    ownerGit && basename(ownerGit) === '.git'
      ? basename(dirname(ownerGit))
      : basename(listener.cwd)
  return {
    port: props.port,
    listening,
    owner: { pid: listener.pid, path: listener.cwd, name },
    sameProject,
  }
}

const isPortFree = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const server = createServer()
    server.once('error', () => done(false))
    server.listen({ port, host: '127.0.0.1' }, () => server.close(() => done(true)))
  })

/** The first free port after `from`, checking at most `span` ports. */
export async function findFreePort(props: {
  from: number
  span?: number
}): Promise<{ port: number | null }> {
  const last = Math.min(65535, props.from + (props.span ?? 50))
  for (let port = props.from + 1; port <= last; port++) {
    if ((await isPortFree(port)) && !(await listeningProcess({ port }))) return { port }
  }
  return { port: null }
}

const previewPortSchema = z.object({ port: z.number().int().min(1).max(65535) }).strict()

const previewPortFile = (props: { root: string }): string =>
  join(settingsRootFor(props).settingsRoot, '.agent-center', 'main-preview.json')

/**
 * The main preview address for this machine. A project whose usual port is
 * taken by another app can move its preview to another port; the choice stays
 * in local settings and never changes the project's files.
 */
export async function readMainPreviewUrl(props: {
  root: string
  fallback: string
}): Promise<{ url: string }> {
  try {
    const parsed = previewPortSchema.safeParse(
      JSON.parse(await readFile(previewPortFile(props), 'utf8')),
    )
    if (!parsed.success) return { url: props.fallback }
    const url = new URL(props.fallback)
    url.port = String(parsed.data.port)
    return { url: url.origin }
  } catch {
    return { url: props.fallback }
  }
}

export async function writeMainPreviewPort(props: {
  root: string
  port: number
  fallback: string
}): Promise<{ url: string }> {
  const { port } = previewPortSchema.parse({ port: props.port })
  const fallbackPort = localPortOf({ url: props.fallback }).port
  if (fallbackPort !== null && port === fallbackPort) {
    try {
      await unlink(previewPortFile(props))
    } catch {
      // No local override to clear.
    }
    return { url: props.fallback }
  }
  const file = previewPortFile(props)
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify({ port }, null, 2)}\n`, { mode: 0o600 })
  await rename(temporary, file)
  return readMainPreviewUrl(props)
}
