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

test('reconnecting a terminal restores output and the same shell state', async () => {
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
  const url = `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=reload-test`
  const first = new WebSocket(url, { origin })
  let second: WebSocket | undefined
  const waitFor = (socket: WebSocket, marker: string) =>
    new Promise<string>((resolve, reject) => {
      let output = ''
      const timeout = setTimeout(
        () => reject(new Error(`Missing ${marker}: ${output}`)),
        10000,
      )
      socket.on('error', reject)
      socket.on('message', (data) => {
        const message = JSON.parse(data.toString())
        if (message.type === 'data') output += message.data
        if (output.includes(marker)) {
          clearTimeout(timeout)
          resolve(output)
        }
      })
    })
  try {
    const firstOutput = waitFor(first, 'saved-value')
    await new Promise<void>((resolve) => first.on('open', resolve))
    first.send(
      JSON.stringify({
        type: 'input',
        data: 'export AC_RELOAD_VALUE=saved-value; printf \'%s\\n\' "$AC_RELOAD_VALUE"\n',
      }),
    )
    await firstOutput
    first.terminate()
    await new Promise<void>((resolve) => first.on('close', resolve))
    second = new WebSocket(url, { origin })
    const replay = waitFor(second, 'saved-value')
    await new Promise<void>((resolve) => second!.on('open', resolve))
    assert.match(await replay, /saved-value/)
    const state = waitFor(second, 'RESTORED:saved-value')
    second.send(
      JSON.stringify({
        type: 'input',
        data: 'printf \'RESTORED:%s\\n\' "$AC_RELOAD_VALUE"\n',
      }),
    )
    await state
  } finally {
    first.terminate()
    second?.terminate()
    await server.close()
  }
})

test('terminal sessions are independent and disposing one leaves the other running', async () => {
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
  const first = new WebSocket(
    `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=first`,
    { origin },
  )
  const second = new WebSocket(
    `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=second`,
    { origin },
  )
  const waitFor = (socket: WebSocket, marker: string) =>
    new Promise<void>((resolve, reject) => {
      let output = ''
      const timeout = setTimeout(() => reject(new Error(`Missing ${marker}`)), 10000)
      socket.on('error', reject)
      socket.on('message', (data) => {
        const message = JSON.parse(data.toString())
        if (message.type === 'data') output += message.data
        if (output.includes(marker)) {
          clearTimeout(timeout)
          resolve()
        }
      })
    })
  try {
    await Promise.all([
      new Promise<void>((resolve) => first.on('open', resolve)),
      new Promise<void>((resolve) => second.on('open', resolve)),
    ])
    const firstReady = waitFor(first, 'FIRST_READY')
    first.send(
      JSON.stringify({
        type: 'input',
        data: "export AC_SESSION_TEST=secret; printf 'FIRST_%s\\n' READY\n",
      }),
    )
    await firstReady
    const isolated = waitFor(second, 'ISOLATED:absent')
    second.send(
      JSON.stringify({
        type: 'input',
        data: 'printf \'ISOLATED:%s\\n\' "${AC_SESSION_TEST:-absent}"\n',
      }),
    )
    await isolated
    first.send(JSON.stringify({ type: 'dispose' }))
    await new Promise<void>((resolve) => first.on('close', resolve))
    const stillRunning = waitFor(second, 'SECOND:alive')
    second.send(JSON.stringify({ type: 'input', data: "printf 'SECOND:%s\\n' alive\n" }))
    await stillRunning
  } finally {
    first.terminate()
    second.terminate()
    await server.close()
  }
})
