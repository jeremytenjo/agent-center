import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createServer } from 'vite'
import WebSocket from 'ws'
import { terminalPlugin } from '../src/server/terminalPlugin/terminalPlugin'

test('workspace terminal starts in the configured root and accepts shell input', async () => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [terminalPlugin({ root: process.cwd() })],
    server: { host: '127.0.0.1', port: 0 },
  })
  await server.listen()
  const address = server.httpServer!.address()
  assert.ok(address && typeof address !== 'string')
  const origin = `http://127.0.0.1:${address.port}`
  const socket = new WebSocket(
    `${origin.replace('http:', 'ws:')}/api/workspace/terminal`,
    { origin },
  )
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Terminal timed out')), 10000)
      let output = ''
      socket.on('error', reject)
      socket.on('open', () => {
        socket.send(JSON.stringify({ type: 'resize', cols: 100, rows: 30 }))
        socket.send(
          JSON.stringify({
            type: 'input',
            data: 'printf "\\nTERMINAL_TEST_READY\\n"; pwd\n',
          }),
        )
      })
      socket.on('message', (data) => {
        const message = JSON.parse(data.toString())
        if (message.type === 'error') reject(new Error(message.message))
        if (message.type === 'data') output += message.data
        if (output.includes('TERMINAL_TEST_READY') && output.includes(process.cwd())) {
          clearTimeout(timeout)
          resolve()
        }
      })
    })
  } finally {
    socket.terminate()
    await server.close()
  }
})

test('workspace terminal rejects connections from another origin', async () => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [terminalPlugin({ root: process.cwd() })],
    server: { host: '127.0.0.1', port: 0 },
  })
  await server.listen()
  const address = server.httpServer!.address()
  assert.ok(address && typeof address !== 'string')
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/workspace/terminal`, {
    origin: 'http://example.com',
  })
  try {
    await new Promise<void>((resolve, reject) => {
      socket.on('open', () => reject(new Error('Untrusted origin was accepted')))
      socket.on('error', () => resolve())
    })
  } finally {
    socket.terminate()
    await server.close()
  }
})
