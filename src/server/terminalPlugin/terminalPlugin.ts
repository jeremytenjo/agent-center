import { chmodSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { HttpServer, Plugin } from 'vite'
import { WebSocket, WebSocketServer } from 'ws'
import type { IPty } from 'node-pty'

const require = createRequire(import.meta.url)

function prepareHelper() {
  if (process.platform === 'win32') return
  const directory = dirname(require.resolve('node-pty/package.json'))
  const candidates = [
    join(directory, 'build/Release/spawn-helper'),
    join(directory, 'prebuilds', `${process.platform}-${process.arch}`, 'spawn-helper'),
  ]
  candidates.filter((path) => existsSync(path)).forEach((path) => chmodSync(path, 0o755))
}

export function terminalPlugin(props: { root: string }): Plugin {
  const attach = (server: HttpServer) => {
    const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536 })
    const upgrade = (
      request: import('node:http').IncomingMessage,
      socket: import('node:stream').Duplex,
      head: Buffer,
    ) => {
      if (request.url !== '/api/workspace/terminal') return
      try {
        const origin = new URL(request.headers.origin ?? '')
        if (
          origin.host !== request.headers.host ||
          !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)
        )
          throw new Error('Invalid origin')
      } catch {
        socket.destroy()
        return
      }
      sockets.handleUpgrade(request, socket, head, (client) =>
        sockets.emit('connection', client),
      )
    }
    server.on('upgrade', upgrade)
    sockets.on('connection', (client) => {
      let terminal: IPty
      try {
        prepareHelper()
        const pty: typeof import('node-pty') = require('node-pty')
        const shell =
          process.platform === 'win32'
            ? process.env.COMSPEC || 'cmd.exe'
            : process.env.SHELL || '/bin/sh'
        terminal = pty.spawn(shell, [], {
          name: 'xterm-256color',
          cwd: props.root,
          cols: 80,
          rows: 24,
          env: { ...process.env, TERM: 'xterm-256color' } as Record<string, string>,
        })
      } catch (error) {
        client.send(
          JSON.stringify({
            type: 'error',
            message: error instanceof Error ? error.message : 'Unable to start terminal',
          }),
        )
        client.close()
        return
      }
      terminal.onData((data) => {
        if (client.readyState === WebSocket.OPEN)
          client.send(JSON.stringify({ type: 'data', data }))
      })
      terminal.onExit(({ exitCode }) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({ type: 'exit', exitCode }))
          client.close()
        }
      })
      client.on('message', (message) => {
        try {
          const value: unknown = JSON.parse(message.toString())
          if (!value || typeof value !== 'object') return
          const input = value as Record<string, unknown>
          if (
            input.type === 'input' &&
            typeof input.data === 'string' &&
            input.data.length <= 32768
          )
            terminal.write(input.data)
          if (
            input.type === 'resize' &&
            Number.isInteger(input.cols) &&
            Number.isInteger(input.rows) &&
            Number(input.cols) >= 2 &&
            Number(input.cols) <= 500 &&
            Number(input.rows) >= 2 &&
            Number(input.rows) <= 500
          )
            terminal.resize(Number(input.cols), Number(input.rows))
        } catch {
          /* Ignore malformed messages. */
        }
      })
      client.on('close', () => {
        try {
          terminal.kill()
        } catch {
          /* Already exited. */
        }
      })
      client.on('error', () => client.terminate())
    })
    server.on('close', () => {
      sockets.clients.forEach((client) => client.terminate())
      sockets.close()
      server.off('upgrade', upgrade)
    })
  }
  return {
    name: 'workspace-terminal',
    configureServer(server) {
      if (server.httpServer) attach(server.httpServer)
    },
    configurePreviewServer(server) {
      attach(server.httpServer)
    },
  }
}
