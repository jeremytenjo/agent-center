import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import type { Writable } from 'node:stream'

import { hostNodeEnvMarker } from '../../src/core/runtime/hostNodeEnv/hostNodeEnv'

/**
 * Starts a project's Agent Center server (Vite dev or preview). The desktop
 * host token is written to an inherited pipe (fd 3), not the environment: a
 * process's initial environment stays readable to every process of the same
 * OS user (`ps eww`), and agents run as that user. The server reads the pipe
 * once at startup (`readHostToken`).
 */
export function spawnProjectServer(props: {
  home: string
  directory: string
  port: number
  prebuilt: boolean
  renderer: string
  hostToken: string
  env: Record<string, string | undefined>
}): { server: ChildProcess } {
  const server = spawn(
    process.execPath,
    [
      path.join(props.home, 'node_modules/vite/bin/vite.js'),
      ...(props.prebuilt
        ? ['preview', '--outDir', props.renderer, '--mode', 'development']
        : []),
      '--host',
      '127.0.0.1',
      '--port',
      String(props.port),
      '--strictPort',
    ],
    {
      cwd:
        process.env.AGENT_CENTER_SOURCE === '1'
          ? (process.env.AGENT_CENTER_PREVIEW_SOURCES ?? props.home)
          : props.home,
      detached: process.platform !== 'win32',
      env: {
        ...process.env,
        ...props.env,
        // Vite replaces NODE_ENV in the server; the server restores this one.
        ...hostNodeEnvMarker({ env: process.env }).marker,
        ELECTRON_RUN_AS_NODE: '1',
        AC_ROOT: props.directory,
        AGENT_CENTER_HOME: props.home,
        AGENT_CENTER_DESKTOP: '1',
        AGENT_CENTER_HOST_TOKEN_FD: '3',
        // The server stops itself once this app is gone (watchHostLifeline).
        AGENT_CENTER_HOST_PID: String(process.pid),
      },
      stdio: ['inherit', 'inherit', 'inherit', 'pipe'],
    },
  )
  const pipe = server.stdio[3] as Writable | null
  // A server that exits before reading must not crash the host with EPIPE.
  pipe?.on('error', () => undefined)
  pipe?.end(props.hostToken)
  return { server }
}
