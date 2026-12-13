import { chmodSync, unlinkSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import path from 'node:path'

const MAX_REQUEST_BYTES = 8 * 1024

export function launcherSocketPath(props: { userData: string }): { path: string } {
  return { path: path.join(props.userData, 'launcher.sock') }
}

function removeSocketFile(props: { socketPath: string }): void {
  try {
    unlinkSync(props.socketPath)
  } catch {
    /* Socket file does not exist or was already removed. */
  }
}

/**
 * Local Unix domain socket for fast external launchers (such as Raycast).
 * Avoids spawning a throwaway second Electron process just to focus the app
 * or open a registered project.
 */
export function createLauncherSocket(props: {
  userData: string
  openProject: (props: { directory: string }) => Promise<void>
  openProjects: () => Promise<void>
}): {
  start: () => Promise<{ path: string }>
  close: () => Promise<void>
} {
  const { path: socketPath } = launcherSocketPath({ userData: props.userData })
  let server: Server | undefined

  const handlePayload = async (raw: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const parsed = raw.trim() ? (JSON.parse(raw) as { project?: unknown }) : {}
      const project =
        typeof parsed.project === 'string' && parsed.project.trim()
          ? parsed.project.trim()
          : undefined
      if (project) await props.openProject({ directory: project })
      else await props.openProjects()
      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  const start = async (): Promise<{ path: string }> => {
    if (server) return { path: socketPath }
    removeSocketFile({ socketPath })
    const instance = createServer((socket) => {
      let buffer = ''
      let settled = false
      const finish = (raw: string): void => {
        if (settled) return
        settled = true
        void handlePayload(raw).then((result) => {
          if (!socket.destroyed) socket.end(`${JSON.stringify(result)}\n`)
        })
      }
      socket.setEncoding('utf8')
      socket.on('data', (chunk: string) => {
        if (settled) return
        buffer += chunk
        if (Buffer.byteLength(buffer, 'utf8') > MAX_REQUEST_BYTES) {
          settled = true
          socket.end(`${JSON.stringify({ ok: false, error: 'Request too large.' })}\n`)
          return
        }
        const newline = buffer.indexOf('\n')
        if (newline >= 0) finish(buffer.slice(0, newline))
      })
      socket.on('end', () => finish(buffer))
      socket.on('error', () => {
        settled = true
      })
    })
    await new Promise<void>((resolve, reject) => {
      instance.once('error', reject)
      instance.listen(socketPath, () => {
        instance.off('error', reject)
        resolve()
      })
    })
    try {
      chmodSync(socketPath, 0o600)
    } catch {
      /* Ignore chmod errors on platforms that do not support socket permissions. */
    }
    server = instance
    return { path: socketPath }
  }

  const close = async (): Promise<void> => {
    const current = server
    server = undefined
    if (current) {
      await new Promise<void>((resolve) => current.close(() => resolve()))
    }
    removeSocketFile({ socketPath })
  }

  return { start, close }
}
