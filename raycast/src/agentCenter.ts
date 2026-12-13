import { getPreferenceValues } from '@raycast/api'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

const USER_DATA_DIR = join(homedir(), 'Library', 'Application Support', 'agent-center')
const LAUNCHER_SOCKET_PATH = join(USER_DATA_DIR, 'launcher.sock')
const LAUNCHER_SOCKET_TIMEOUT_MS = 400

type Project = { name: string; path: string; available: boolean }

export function listProjects(): { projects: Project[] } {
  const directory = USER_DATA_DIR
  let projects: { name: string; path: string }[] = []
  try {
    const stored = JSON.parse(readFileSync(join(directory, 'projects.json'), 'utf8'))
    if (Array.isArray(stored.projects))
      projects = stored.projects.filter(
        (project: { name?: unknown; path?: unknown }) =>
          typeof project.name === 'string' && typeof project.path === 'string',
      )
  } catch {
    /* A new installation has no registry yet. */
  }
  if (!projects.length) {
    try {
      const legacy = JSON.parse(readFileSync(join(directory, 'project.json'), 'utf8'))
      if (typeof legacy.directory === 'string')
        projects = [{ name: basename(legacy.directory), path: legacy.directory }]
    } catch {
      /* No legacy project. */
    }
  }
  return {
    projects: projects.map((project) => ({
      ...project,
      available: existsSync(join(project.path, '.git')),
    })),
  }
}

/** The app's main process; its project servers run the same binary with other arguments. */
const APP_PROCESS = /Agent Center\.app\/Contents\/MacOS\/Electron \.(\s|$)/

function agentCenterRunning(): boolean {
  try {
    return execFileSync('/bin/ps', ['-axo', 'command='], { encoding: 'utf8' })
      .split('\n')
      .some((line) => APP_PROCESS.test(line))
  } catch {
    return false
  }
}

/**
 * The Electron bundle `npm run desktop` prepares for Agent Center. Its folder
 * is named after the Electron version and the app icon, so take the newest
 * one for the installed version.
 */
function electronApp(repository: string): string | null {
  try {
    const { version } = JSON.parse(
      readFileSync(join(repository, 'node_modules', 'electron', 'package.json'), 'utf8'),
    ) as { version: string }
    const cache = join(repository, 'node_modules', '.cache', 'agent-center-electron')
    const executable = readdirSync(cache)
      .filter((name) => name === version || name.startsWith(`${version}-`))
      .map((name) => join(cache, name, 'Agent Center.app', 'Contents', 'MacOS', 'Electron'))
      .filter((path) => existsSync(path))
      .sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)[0]
    return executable && existsSync(join(repository, 'desktop', '.build', 'main.cjs'))
      ? executable
      : null
  } catch {
    return null
  }
}

/**
 * Ask an already-running Agent Center instance over its local Unix socket.
 * Returns `{ handled: false }` when no instance is listening on the socket so
 * the caller can fall back to launching the app.
 */
function sendToRunningApp(props: { project?: string }): Promise<{ handled: boolean }> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(LAUNCHER_SOCKET_PATH)
    let buffer = ''
    let settled = false
    const finish = (outcome: { handled: boolean } | { error: Error }): void => {
      if (settled) return
      settled = true
      socket.destroy()
      if ('error' in outcome) reject(outcome.error)
      else resolve(outcome)
    }
    socket.setTimeout(LAUNCHER_SOCKET_TIMEOUT_MS, () => finish({ handled: false }))
    socket.on('error', () => finish({ handled: false }))
    socket.setEncoding('utf8')
    socket.on('connect', () => {
      socket.write(`${JSON.stringify(props.project ? { project: props.project } : {})}\n`)
    })
    socket.on('data', (chunk: string) => {
      buffer += chunk
      const newline = buffer.indexOf('\n')
      if (newline < 0) return
      try {
        const reply = JSON.parse(buffer.slice(0, newline)) as {
          ok?: unknown
          error?: unknown
        }
        if (reply.ok === true) finish({ handled: true })
        else
          finish({
            error: new Error(
              typeof reply.error === 'string'
                ? reply.error
                : 'Could not open Agent Center.',
            ),
          })
      } catch {
        finish({ handled: false })
      }
    })
    socket.on('end', () => finish({ handled: false }))
  })
}

/**
 * Open Agent Center, or a project in it. Every project has its own window:
 * Agent Center focuses the project's window when it is already open and
 * otherwise opens one. When the app is running, it answers directly over its
 * local launcher socket without spawning a second Electron process.
 */
export async function openAgentCenter(props: {
  project?: string
}): Promise<{ fast: boolean }> {
  const { handled } = await sendToRunningApp(props)
  if (handled) return { fast: true }
  const configured = getPreferenceValues<{ repository: string }>().repository.trim()
  const repository = configured.startsWith('~/')
    ? join(homedir(), configured.slice(2))
    : configured
  if (!existsSync(join(repository, 'package.json')))
    throw new Error('Set the Agent Center repository path in extension preferences.')
  // The `=` form survives Chromium reordering a second launch's arguments.
  const args = props.project ? [`--project=${props.project}`] : []
  const executable = agentCenterRunning() ? electronApp(repository) : null
  if (executable) {
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    // A separate user data folder would start a second app instead.
    delete env.AGENT_CENTER_USER_DATA
    spawn(executable, ['.', ...args], {
      cwd: repository,
      detached: true,
      stdio: 'ignore',
      env,
    }).unref()
    return { fast: false }
  }
  const child = spawn(
    '/bin/zsh',
    ['-lic', 'npm run desktop -- "$@"', 'agent-center', ...args],
    {
      cwd: repository,
      detached: true,
      stdio: 'ignore',
    },
  )
  child.unref()
  return { fast: false }
}
