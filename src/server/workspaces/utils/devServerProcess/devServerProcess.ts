import { spawn, spawnSync } from 'node:child_process'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { createServer } from 'node:net'

import type { DevServerView } from '../../devServers'

export type DevServer = DevServerView & {
  root: string
  pid?: number
  marker?: string
  logPath?: string
  probe?: ReturnType<typeof setTimeout>
}

const logLimit = 8000

export const namesItsOwnPort = (script: string): boolean =>
  /(^|\s)(--port(=|\s)|-p\s)/.test(script)

export const isPortFree = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const server = createServer()
    server.unref()
    server.once('error', () => done(false))
    server.listen({ port, host: '127.0.0.1' }, () => server.close(() => done(true)))
  })

export const responds = async (url: string): Promise<boolean> => {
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

/** Starts the detached supervisor that runs `npm run dev` with its output in the log file. */
export function spawnDevServerSupervisor(props: {
  server: DevServer & { marker: string; logPath: string }
  script: string
  env: NodeJS.ProcessEnv
}): void {
  const { server } = props
  const fd = openSync(server.logPath, 'w', 0o600)
  try {
    const child = spawn(process.execPath, ['-e', supervisor, server.marker], {
      cwd: server.root,
      env: {
        ...props.env,
        PORT: String(server.port),
        BROWSER: 'none',
        AC_DEV_PORT_ARG: namesItsOwnPort(props.script) ? '0' : '1',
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
}

/** Whether the server's supervisor still runs, checked by its marker argument. */
export function devServerAlive(server: DevServer): boolean {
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

export function stopDevServerProcess(server: DevServer): void {
  if (!server.pid || !devServerAlive(server)) return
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

/**
 * Reads the end of the server's log and picks up the local port it printed.
 * Returns whether the port changed.
 */
export function readDevServerLog(server: DevServer): { portChanged: boolean } {
  if (!server.logPath) return { portChanged: false }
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
      ...server.log.matchAll(/https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d{2,5})/g),
    ]
    const port = Number(matches.at(-1)?.[1])
    if (port > 0 && port <= 65535 && port !== server.port) {
      server.port = port
      server.url = `http://127.0.0.1:${port}`
      return { portChanged: true }
    }
  } catch {
    /* The log may not exist until the supervisor starts. */
  }
  return { portChanged: false }
}
