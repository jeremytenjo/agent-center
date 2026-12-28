import type { ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import path from 'node:path'

import { registerDebugServer } from '../../src/core/runtime/debugServerRegistry/debugServerRegistry'
import { prepareProjectSettings } from '../projects/projectSettings'
import { spawnProjectServer } from '../spawnProjectServer/spawnProjectServer'

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = createServer()
    socket.on('error', reject)
    socket.listen(0, '127.0.0.1', () => {
      const port = (socket.address() as AddressInfo).port
      socket.close(() => resolve(port))
    })
  })
}

/**
 * Starts a project's Agent Center server with a fresh host token, for a
 * window or for the phone gateway. `ready` settles once the server answers,
 * or with false when it exits, is cancelled, or takes longer than 15 seconds.
 */
export async function startProjectServer(props: {
  home: string
  userData: string
  directory: string
  isHome: boolean
  globalSettingsRoot: string
  env?: Record<string, string | undefined>
  cancelled?: () => boolean
}): Promise<{
  server: ChildProcess
  url: string
  hostToken: string
  ready: Promise<boolean>
}> {
  const settingsRoot = (
    await prepareProjectSettings({
      userData: props.userData,
      directory: props.directory,
      moveData: process.env.AGENT_CENTER_BUILD !== 'dev',
    })
  ).root
  const hostToken = randomBytes(32).toString('hex')
  const port = await freePort()
  const debugId = randomUUID()
  const debugDirectory = path.join(
    props.userData,
    'debug-servers',
    process.env.AGENT_CENTER_BUILD === 'dev' ? 'dev' : 'everyday',
  )
  const renderer = path.join('desktop', '.build', 'renderer')
  const prebuilt =
    process.env.AGENT_CENTER_SOURCE !== '1' &&
    existsSync(path.join(props.home, renderer, 'index.html'))
  const { server } = spawnProjectServer({
    home: props.home,
    directory: props.directory,
    port,
    prebuilt,
    renderer,
    hostToken,
    env: {
      AGENT_CENTER_DEBUG_SERVER_ID: debugId,
      AGENT_CENTER_DEBUG_REGISTRY_DIRECTORY: debugDirectory,
      AGENT_CENTER_SETTINGS_ROOT: settingsRoot,
      AGENT_CENTER_GLOBAL_SETTINGS_ROOT: props.globalSettingsRoot,
      AGENT_CENTER_PROJECT_SETTINGS_DIR: path.join(props.userData, 'projects'),
      AGENT_CENTER_PROJECTS_FILE: path.join(props.userData, 'projects.json'),
      AGENT_CENTER_PROVIDER_SCOPE: props.isHome ? 'global' : 'project',
      ...props.env,
    },
  })
  if (server.pid) {
    try {
      const { unregister } = registerDebugServer({
        directory: debugDirectory,
        server: {
          id: debugId,
          root: props.directory,
          pid: server.pid,
          port,
          startedAt: new Date().toISOString(),
          isHome: props.isHome,
        },
      })
      server.once('exit', () => {
        try {
          unregister()
        } catch {
          /* The process is gone even if the inventory cannot be updated. */
        }
      })
    } catch {
      /* Diagnostics must not prevent a project server from starting. */
    }
  }
  const url = `http://127.0.0.1:${port}`
  const readiness = prebuilt ? '/.agent-center/renderer-ready' : '/api/health'
  const ready = (async (): Promise<boolean> => {
    const deadline = Date.now() + 15_000
    while (
      Date.now() < deadline &&
      server.exitCode === null &&
      server.signalCode === null &&
      !props.cancelled?.()
    ) {
      try {
        if ((await fetch(url + readiness, { signal: AbortSignal.timeout(500) })).ok)
          return true
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    return false
  })()
  return { server, url, hostToken, ready }
}

/** Asks a project server to shut down, then ends its process group. */
export async function stopProjectServer(props: {
  server: ChildProcess | undefined
  url: string | undefined
}): Promise<void> {
  if (props.url) {
    try {
      await fetch(props.url + '/api/desktop/shutdown', {
        method: 'POST',
        signal: AbortSignal.timeout(1000),
      })
    } catch {}
  }
  const child = props.server
  if (child && child.pid && child.exitCode === null) {
    try {
      process.kill(process.platform === 'win32' ? child.pid : -child.pid, 'SIGTERM')
    } catch {}
  }
}
