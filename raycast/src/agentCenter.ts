import { getPreferenceValues } from '@raycast/api'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

const USER_DATA_DIR = join(homedir(), 'Library', 'Application Support', 'agent-center')
const LAUNCHER_SOCKET_TIMEOUT_MS = 400

type Project = { name: string; path: string; available: boolean }

/**
 * The two local builds. Agent Center is the everyday app, a snapshot of main;
 * Agent Center Dev runs live from the checkout. They share the projects list.
 */
export type Build = 'everyday' | 'dev'

export const buildName: Record<Build, string> = {
  everyday: 'Agent Center',
  dev: 'Agent Center Dev',
}

/** Each build listens on its own socket; Dev keeps its state in builds/dev. */
const launcherSocketPath = (build: Build): string =>
  build === 'dev'
    ? join(USER_DATA_DIR, 'builds', 'dev', 'launcher.sock')
    : join(USER_DATA_DIR, 'launcher.sock')

/** The npm script that starts each build. */
const startScript: Record<Build, string> = {
  everyday: 'desktop',
  dev: 'desktop:dev',
}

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

/**
 * Ask an already-running Agent Center instance over its local Unix socket.
 * Returns `{ handled: false }` when no instance is listening on the socket so
 * the caller can fall back to launching the app.
 */
function sendToRunningApp(props: {
  build: Build
  project?: string
}): Promise<{ handled: boolean }> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(launcherSocketPath(props.build))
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
                : `Could not open ${buildName[props.build]}.`,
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
 * Open a build of Agent Center, or a project in it. Every project has its own
 * window: the app focuses the project's window when it is already open and
 * otherwise opens one. A running app answers directly over its local launcher
 * socket; otherwise the build's npm script starts it.
 */
export async function openAgentCenter(props: {
  build: Build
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
  const child = spawn(
    '/bin/zsh',
    ['-lic', `npm run ${startScript[props.build]} -- "$@"`, 'agent-center', ...args],
    { cwd: repository, detached: true, stdio: 'ignore' },
  )
  child.unref()
  return { fast: false }
}
