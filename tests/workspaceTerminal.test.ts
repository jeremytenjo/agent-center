import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { chmod, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import WebSocket from 'ws'
import { terminalPlugin } from '../src/server/terminalPlugin/terminalPlugin'
import { readPreviewEnvironment } from '../src/server/terminalPlugin/previewEnvironment/previewEnvironment'
import {
  findForegroundProcess,
  parseProcessList,
} from '../src/server/terminalPlugin/foregroundProcess/foregroundProcess'
import { prepareTerminalLayout } from '../src/modules/workspace/ui/WorkspaceTerminal/utils/prepareTerminalLayout/prepareTerminalLayout'
import {
  closeScreen,
  openScreen,
  screenAvailable,
  screenExists,
  terminalScreenName,
} from '../src/server/terminalPlugin/screenSessions/screenSessions'

test('persisting terminal layout keeps script identity without persisting one-shot startup state', () => {
  const live = {
    panels: {
      dev: {
        params: {
          command: 'npm run dev',
          script: 'dev',
          preview: true,
          previewStart: true,
        },
      },
    },
  }
  const snapshot = prepareTerminalLayout({ layout: live }).layout
  assert.deepEqual(snapshot.panels?.dev?.params, { script: 'dev', preview: true })
  assert.equal(live.panels.dev.params.command, 'npm run dev')
  assert.equal(live.panels.dev.params.previewStart, true)
  assert.deepEqual(
    prepareTerminalLayout({
      layout: {
        panels: { dev: { params: { script: 'dev', preview: true, previewStart: true } } },
      },
    }).layout.panels?.dev?.params,
    { script: 'dev', preview: true },
  )
})

test('identifies the foreground command of the matching terminal session', () => {
  const output = [
    '100 1 100 0 ?? SCREEN -dmS agent-center-example zsh -l',
    '101 100 101 101 ttys001 login -pflq user zsh -l',
    '102 101 102 120 ttys001 -zsh',
    '120 102 120 120 ttys001 npm run dev',
    '121 120 120 120 ttys001 node /project/node_modules/.bin/vite',
    '130 102 130 120 ttys001 sleep 60',
    '200 1 200 0 ?? SCREEN -dmS agent-center-other zsh -l',
    '201 200 201 201 ttys002 -zsh',
  ].join('\n')
  const processes = parseProcessList({ output }).processes
  assert.equal(
    findForegroundProcess({
      processes,
      pid: 999,
      screenName: 'agent-center-example',
    }).title,
    'npm run dev',
  )
  assert.equal(
    findForegroundProcess({
      processes,
      pid: 999,
      screenName: 'agent-center-other',
    }).title,
    null,
  )
  assert.equal(
    findForegroundProcess({ processes, pid: 999, screenName: 'unknown' }).title,
    null,
  )
})

test('terminal layout stores the original title instead of a running command', () => {
  const live = {
    panels: {
      one: { title: 'npm run dev', params: { defaultTitle: 'Terminal 1' } },
    },
  }
  assert.equal(
    prepareTerminalLayout({ layout: live }).layout.panels?.one?.title,
    'Terminal 1',
  )
  assert.equal(live.panels.one.title, 'npm run dev')
})

test('preview terminals receive configured environment', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terminal-preview-env-'))
  try {
    await writeFile(
      join(root, '.env.local'),
      'AC_PREVIEW_TEST=file\nAC_PREVIEW_ONLY=present\n',
    )
    await writeFile(
      join(root, 'agent-center.config.ts'),
      "export default { preview: { envFile: '.env.local', env: { AC_PREVIEW_TEST: 'configured' } } }",
    )
    const { env } = await readPreviewEnvironment({
      root,
      fallbackPreviewUrl: 'http://127.0.0.1:4000',
    })
    assert.equal(env.AC_PREVIEW_TEST, 'configured')
    assert.equal(env.AC_PREVIEW_ONLY, 'present')
    assert.equal(env.PORT, '4000')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('preview terminals start even when project config has diagnostics', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terminal-preview-invalid-config-'))
  try {
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ scripts: { dev: 'next dev' } }),
    )
    await writeFile(
      join(root, 'agent-center.config.ts'),
      'export default { preview: { npmScript: "dev" }, value: process.env.MISSING }',
    )
    const { env } = await readPreviewEnvironment({
      root,
      fallbackPreviewUrl: 'http://127.0.0.1:3003',
    })
    assert.equal(env.BROWSER, 'none')
    assert.equal(env.PORT, '3003')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test(
  'reports a running npm command and clears it after completion',
  { skip: !screenAvailable().available },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'terminal-process-title-'))
    const sessionId = `title-${randomUUID()}`
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({
        scripts: { hold: 'node -e "setTimeout(() => {}, 4500)"' },
      }),
    )
    const server = await createServer({
      configFile: false,
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [terminalPlugin({ root })],
      server: { host: '127.0.0.1', port: 0 },
    })
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const origin = `http://127.0.0.1:${address.port}`
    const socket = new WebSocket(
      `${origin.replace('http:', 'ws:')}/api/workspace/terminal?session=${sessionId}`,
      { origin },
    )
    try {
      await new Promise<void>((resolve, reject) => {
        let running = false
        const timeout = setTimeout(
          () => reject(new Error('Did not observe command start and finish')),
          15000,
        )
        socket.on('error', reject)
        socket.on('open', () =>
          socket.send(JSON.stringify({ type: 'input', data: 'npm run hold\n' })),
        )
        socket.on('message', (data) => {
          const message = JSON.parse(data.toString())
          if (message.type === 'error') reject(new Error(message.message))
          if (message.type !== 'process') return
          if (message.title === 'npm run hold') running = true
          if (running && message.title === null) {
            clearTimeout(timeout)
            resolve()
          }
        })
      })
    } finally {
      socket.terminate()
      await server.close()
      closeScreen({ name: terminalScreenName({ root, id: sessionId }).name })
      await rm(root, { recursive: true, force: true })
    }
  },
)

test('npm run dev executes from the configured project checkout', async () => {
  const root = await mkdtemp(join(tmpdir(), 'workspace-dev-'))
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ scripts: { dev: 'node dev.js' } }),
  )
  await writeFile(join(root, 'dev.js'), "console.log('DEV_RUN_ROOT:' + process.cwd())\n")
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [terminalPlugin({ root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  let socket: WebSocket | undefined
  try {
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const origin = `http://127.0.0.1:${address.port}`
    socket = new WebSocket(`${origin.replace('http:', 'ws:')}/api/workspace/terminal`, {
      origin,
    })
    const expected = `DEV_RUN_ROOT:${await realpath(root)}`
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Dev command timed out')), 20000)
      let output = ''
      socket!.on('error', reject)
      socket!.on('open', () =>
        socket!.send(JSON.stringify({ type: 'input', data: 'npm run dev\n' })),
      )
      socket!.on('message', (data) => {
        const message = JSON.parse(data.toString())
        if (message.type === 'error') reject(new Error(message.message))
        if (message.type === 'data') output += message.data
        if (output.includes(expected)) {
          clearTimeout(timeout)
          resolve()
        }
      })
    })
  } finally {
    socket?.terminate()
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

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

test('workspace-scoped session ids can open the terminal socket', async () => {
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
  // The terminal client scopes a panel session to its workspace.
  const sessionId = `probe-${randomUUID()}@main`
  const socket = new WebSocket(
    `${origin.replace('http:', 'ws:')}/api/workspace/terminal?session=${encodeURIComponent(sessionId)}&workspace=main&cols=80&rows=24`,
    { origin },
  )
  let opened = false
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Terminal connection timed out')),
        10000,
      )
      socket.on('open', () => {
        opened = true
        socket.send(JSON.stringify({ type: 'dispose' }))
        clearTimeout(timeout)
        resolve()
      })
      socket.on('error', (error) => {
        clearTimeout(timeout)
        reject(error)
      })
      socket.on('close', () => {
        clearTimeout(timeout)
        if (opened) resolve()
      })
    })
    assert.equal(opened, true)
  } finally {
    socket.terminate()
    await server.close()
    if (screenAvailable().available)
      closeScreen({
        name: terminalScreenName({ root: process.cwd(), id: sessionId }).name,
      })
  }
})

test('reconnecting a terminal restores output and the same shell state', async () => {
  const sessionId = `test-${randomUUID()}`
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
  const url = `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=${sessionId}`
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
    if (screenAvailable().available)
      closeScreen({
        name: terminalScreenName({ root: process.cwd(), id: sessionId }).name,
      })
  }
})

test('a fresh terminal connection replaces the shell left on the same session', async () => {
  const sessionId = `test-${randomUUID()}`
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
  const url = `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=${sessionId}`
  const first = new WebSocket(url, { origin })
  let second: WebSocket | undefined
  const collect = (socket: WebSocket) => {
    const state = { output: '', reattached: undefined as boolean | undefined }
    socket.on('message', (data) => {
      const message = JSON.parse(data.toString())
      if (message.type === 'data') state.output += message.data
      if (message.type === 'session') state.reattached = message.reattached === true
    })
    return state
  }
  const until = async (check: () => boolean, label: string) => {
    const deadline = Date.now() + 10000
    while (!check()) {
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`)
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
  try {
    const firstState = collect(first)
    await new Promise<void>((resolve) => first.on('open', resolve))
    first.send(
      JSON.stringify({
        type: 'input',
        data: 'export AC_FRESH_VALUE=stale-shell; printf \'%s\\n\' "$AC_FRESH_VALUE"\n',
      }),
    )
    await until(() => firstState.output.includes('stale-shell'), 'first shell')
    first.terminate()
    await new Promise<void>((resolve) => first.on('close', resolve))
    second = new WebSocket(`${url}&restart=1&fresh=1`, { origin })
    const secondState = collect(second)
    await new Promise<void>((resolve) => second!.on('open', resolve))
    await until(() => secondState.reattached !== undefined, 'session message')
    assert.equal(secondState.reattached, false)
    second.send(
      JSON.stringify({
        type: 'input',
        data: 'printf \'VALUE:[%s]\\n\' "$AC_FRESH_VALUE"\n',
      }),
    )
    await until(() => secondState.output.includes('VALUE:[]'), 'fresh shell output')
    assert.doesNotMatch(secondState.output, /stale-shell/)
  } finally {
    first.terminate()
    second?.terminate()
    await server.close()
    if (screenAvailable().available)
      closeScreen({
        name: terminalScreenName({ root: process.cwd(), id: sessionId }).name,
      })
  }
})

test('terminal sessions are independent and disposing one leaves the other running', async () => {
  const firstId = `test-${randomUUID()}`
  const secondId = `test-${randomUUID()}`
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
    `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=${firstId}`,
    { origin },
  )
  const second = new WebSocket(
    `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=${secondId}`,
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
    if (screenAvailable().available) {
      closeScreen({
        name: terminalScreenName({ root: process.cwd(), id: firstId }).name,
      })
      closeScreen({
        name: terminalScreenName({ root: process.cwd(), id: secondId }).name,
      })
    }
  }
})

test(
  'terminal process survives server shutdown and reattaches without rerunning',
  { skip: !screenAvailable().available },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'workspace-persistence-'))
    const sessionId = `test-${randomUUID()}`
    const release = join(root, 'release')
    const start = async () => {
      const server = await createServer({
        configFile: false,
        optimizeDeps: { noDiscovery: true, include: [] },
        plugins: [terminalPlugin({ root })],
        server: { host: '127.0.0.1', port: 0 },
      })
      await server.listen()
      const address = server.httpServer!.address()
      assert.ok(address && typeof address !== 'string')
      const origin = `http://127.0.0.1:${address.port}`
      return { server, origin }
    }
    let firstServer: Awaited<ReturnType<typeof start>> | undefined
    let secondServer: Awaited<ReturnType<typeof start>> | undefined
    let first: WebSocket | undefined
    let second: WebSocket | undefined
    try {
      firstServer = await start()
      first = new WebSocket(
        `${firstServer.origin.replace('http:', 'ws:')}/api/workspace/terminal?session=${sessionId}`,
        { origin: firstServer.origin },
      )
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Initial shell timed out')),
          10000,
        )
        first!.on('error', reject)
        first!.on('open', () =>
          first!.send(
            JSON.stringify({
              type: 'input',
              // The process waits for the test to reattach instead of sleeping a fixed
              // time, so its output always arrives live on the resumed connection.
              data: `export AC_RESTART_TEST=stillhere; printf '%s%s\\n' 'SHELL_' 'READY'; while [ ! -f '${release}' ]; do sleep 0.05; done; printf '%s%s\\n' 'PROCESS_' 'SURVIVED'\n`,
            }),
          ),
        )
        first!.on('message', (data) => {
          const message = JSON.parse(data.toString())
          if (message.type === 'data' && message.data.includes('SHELL_READY')) {
            clearTimeout(timer)
            resolve()
          }
        })
      })
      first.terminate()
      await firstServer.server.close()
      firstServer = undefined
      secondServer = await start()
      second = new WebSocket(
        `${secondServer.origin.replace('http:', 'ws:')}/api/workspace/terminal?session=${sessionId}&resume=1`,
        { origin: secondServer.origin },
      )
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () =>
            reject(
              new Error(
                'Process did not survive restart ' +
                  JSON.stringify({ reattached, output: output.slice(-600) }),
              ),
            ),
          12000,
        )
        let output = ''
        let reattached = false
        second!.on('error', reject)
        second!.on('message', (data) => {
          const message = JSON.parse(data.toString())
          if (message.type === 'error') reject(new Error(message.message))
          if (message.type === 'session') {
            reattached = message.reattached === true
            if (reattached) void writeFile(release, '')
          }
          if (message.type === 'data') output += message.data
          if (reattached && output.includes('PROCESS_SURVIVED')) {
            clearTimeout(timer)
            resolve()
          }
        })
      })
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Shell state was not restored')),
          10000,
        )
        let output = ''
        second!.on('message', (data) => {
          const message = JSON.parse(data.toString())
          if (message.type === 'data') output += message.data
          if (output.includes('SHELL_STATE:stillhere')) {
            clearTimeout(timer)
            resolve()
          }
        })
        second!.send(
          JSON.stringify({
            type: 'input',
            data: 'printf \'SHELL_STATE:%s\\n\' "$AC_RESTART_TEST"\n',
          }),
        )
      })
    } finally {
      first?.terminate()
      second?.terminate()
      await firstServer?.server.close()
      await secondServer?.server.close()
      closeScreen({ name: terminalScreenName({ root, id: sessionId }).name })
      await rm(root, { recursive: true, force: true })
    }
  },
)

test(
  'restoring a missing script session does not launch a new shell',
  { skip: !screenAvailable().available },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'workspace-missing-session-'))
    const sessionId = `test-${randomUUID()}`
    const server = await createServer({
      configFile: false,
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [terminalPlugin({ root })],
      server: { host: '127.0.0.1', port: 0 },
    })
    let socket: WebSocket | undefined
    try {
      await server.listen()
      const address = server.httpServer!.address()
      assert.ok(address && typeof address !== 'string')
      const origin = `http://127.0.0.1:${address.port}`
      socket = new WebSocket(
        `${origin.replace('http:', 'ws:')}/api/workspace/terminal?session=${sessionId}&resume=1`,
        { origin },
      )
      const message = await new Promise<{ type: string; message: string }>(
        (resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Missing terminal response')),
            10000,
          )
          socket!.on('error', reject)
          socket!.on('message', (data) => {
            clearTimeout(timer)
            resolve(JSON.parse(data.toString()))
          })
        },
      )
      assert.equal(message.type, 'error')
      assert.match(message.message, /no longer running/)
      assert.equal(
        screenExists({ name: terminalScreenName({ root, id: sessionId }).name }).exists,
        false,
      )
    } finally {
      socket?.terminate()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  },
)

test(
  'persistent terminal process survives termination of its parent process group',
  { skip: !screenAvailable().available || process.platform === 'win32' },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'workspace-process-group-'))
    const id = `test-${randomUUID()}`
    const name = terminalScreenName({ root, id }).name
    const output = join(root, 'survived.txt')
    const ready = join(root, 'ready')
    const release = join(root, 'release')
    const source = `const {spawnSync}=require('node:child_process');const result=spawnSync('/usr/bin/screen',['-dmS',process.argv[1],'/bin/sh','-c','touch "$2"; until test -f "$3"; do sleep 0.05; done; printf survived > "$1"','sh',...process.argv.slice(2,5)],{cwd:process.argv[5]});if(result.status!==0)process.exit(1);setInterval(()=>{},1000)`
    const child = spawn(
      process.execPath,
      ['-e', source, name, output, ready, release, root],
      {
        detached: true,
        stdio: 'ignore',
      },
    )
    const childExit = new Promise<{
      code: number | null
      signal: NodeJS.Signals | null
    }>((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', (code, signal) => resolve({ code, signal }))
    })
    try {
      await Promise.race([
        (async () => {
          for (let attempt = 0; attempt < 100; attempt += 1) {
            if (await stat(ready).catch(() => undefined)) return
            await new Promise((resolve) => setTimeout(resolve, 100))
          }
          throw new Error('The shell inside Screen did not signal readiness.')
        })(),
        childExit.then(({ code, signal }) => {
          throw new Error(
            `Screen launcher exited before shell readiness: ${code ?? signal}`,
          )
        }),
      ])
      process.kill(-child.pid!, 'SIGTERM')
      assert.equal((await childExit).signal, 'SIGTERM')
      await writeFile(release, '')
      let result = ''
      let attempt = 0
      while (attempt < 40 && !result) {
        result = await readFile(output, 'utf8').catch(() => '')
        if (!result) await new Promise((resolve) => setTimeout(resolve, 100))
        attempt++
      }
      assert.equal(result, 'survived')
    } finally {
      if (child.exitCode === null && child.pid) {
        try {
          process.kill(-child.pid, 'SIGTERM')
        } catch {}
      }
      closeScreen({ name })
      await rm(root, { recursive: true, force: true })
    }
  },
)

test(
  'persistent terminals keep output in the normal buffer so scrollback works',
  { skip: !screenAvailable().available },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'workspace-terminal-scroll-'))
    const sessionId = `test-${randomUUID()}`
    const server = await createServer({
      configFile: false,
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [terminalPlugin({ root })],
      server: { host: '127.0.0.1', port: 0 },
    })
    let socket: WebSocket | undefined
    try {
      await server.listen()
      const address = server.httpServer!.address()
      assert.ok(address && typeof address !== 'string')
      const origin = `http://127.0.0.1:${address.port}`
      socket = new WebSocket(
        `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=${sessionId}`,
        { origin },
      )
      const output = await new Promise<string>((resolve, reject) => {
        let text = ''
        const timeout = setTimeout(
          () => reject(new Error(`Missing terminal output: ${text}`)),
          10000,
        )
        socket!.on('error', reject)
        socket!.on('open', () => {
          socket!.send(
            JSON.stringify({
              type: 'input',
              data: "printf '\\nSCROLL_READY\\n'\n",
            }),
          )
        })
        socket!.on('message', (data) => {
          const message = JSON.parse(data.toString())
          if (message.type === 'error') reject(new Error(message.message))
          if (message.type === 'data') text += message.data
          if (text.includes('SCROLL_READY')) {
            clearTimeout(timeout)
            resolve(text)
          }
        })
      })
      assert.equal(output.includes('\u001b[?1049h'), false)
      assert.equal(output.includes('\u001b[?47h'), false)
    } finally {
      socket?.terminate()
      await server.close()
      closeScreen({ name: terminalScreenName({ root, id: sessionId }).name })
      await rm(root, { recursive: true, force: true })
    }
  },
)

test(
  'persistent terminal starts at the requested size and preserves UTF-8 output',
  { skip: !screenAvailable().available },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'workspace-terminal-utf8-'))
    const sessionId = `test-${randomUUID()}`
    const server = await createServer({
      configFile: false,
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [terminalPlugin({ root })],
      server: { host: '127.0.0.1', port: 0 },
    })
    let socket: WebSocket | undefined
    try {
      await server.listen()
      const address = server.httpServer!.address()
      assert.ok(address && typeof address !== 'string')
      const origin = `http://127.0.0.1:${address.port}`
      socket = new WebSocket(
        `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=${sessionId}&cols=132&rows=47`,
        { origin },
      )
      const output = await new Promise<string>((resolve, reject) => {
        let text = ''
        const timeout = setTimeout(
          () => reject(new Error(`Missing terminal output: ${text}`)),
          10000,
        )
        socket!.on('error', reject)
        socket!.on('open', () => {
          socket!.send(
            JSON.stringify({
              type: 'input',
              data: "printf '\\nSIZE:'; stty size; printf 'UTF8:\\342\\234\\223:END\\n'\n",
            }),
          )
        })
        socket!.on('message', (data) => {
          const message = JSON.parse(data.toString())
          if (message.type === 'error') reject(new Error(message.message))
          if (message.type === 'data') text += message.data
          if (text.includes('UTF8:✓:END')) {
            clearTimeout(timeout)
            resolve(text)
          }
        })
      })
      assert.match(output, /SIZE:47 132/)
    } finally {
      socket?.terminate()
      await server.close()
      closeScreen({ name: terminalScreenName({ root, id: sessionId }).name })
      await rm(root, { recursive: true, force: true })
    }
  },
)

test(
  'a new persistent terminal shell starts at the requested size, not screen’s 80x24 default',
  { skip: !screenAvailable().available },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'workspace-terminal-startsize-'))
    const sessionId = `test-${randomUUID()}`
    const sizeFile = join(root, 'startup-size.txt')
    const shellScript = join(root, 'record-size-shell')
    // The shell records its size before printing anything, which is when the
    // first prompt is drawn.
    await writeFile(
      shellScript,
      `#!/bin/sh\nstty size > "${sizeFile}"\nexec /bin/sh "$@"\n`,
    )
    await chmod(shellScript, 0o755)
    const previousShell = process.env.SHELL
    process.env.SHELL = shellScript
    const server = await createServer({
      configFile: false,
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [terminalPlugin({ root })],
      server: { host: '127.0.0.1', port: 0 },
    })
    let socket: WebSocket | undefined
    try {
      await server.listen()
      const address = server.httpServer!.address()
      assert.ok(address && typeof address !== 'string')
      socket = new WebSocket(
        `ws://127.0.0.1:${address.port}/api/workspace/terminal?session=${sessionId}&cols=132&rows=47`,
        { origin: `http://127.0.0.1:${address.port}` },
      )
      const deadline = Date.now() + 10000
      let size = ''
      while (Date.now() < deadline) {
        size = await readFile(sizeFile, 'utf8').catch(() => '')
        if (size.trim()) break
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      assert.equal(size.trim(), '47 132')
    } finally {
      if (previousShell === undefined) delete process.env.SHELL
      else process.env.SHELL = previousShell
      socket?.terminate()
      await server.close()
      closeScreen({ name: terminalScreenName({ root, id: sessionId }).name })
      await rm(root, { recursive: true, force: true })
    }
  },
)

test(
  'reattaching a persistent terminal detaches other displays instead of adding one',
  { skip: !screenAvailable().available },
  async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'ac-screen-reattach-')))
    const name = terminalScreenName({ root, id: randomUUID() }).name
    try {
      const started = spawnSync('/usr/bin/screen', [
        '-dmS',
        name,
        '/bin/sh',
        '-c',
        'sleep 30',
      ])
      assert.equal(started.status, 0)
      const screen = openScreen({ root, name, resumeOnly: true })
      assert.equal(screen.attached, true)
      assert.deepEqual(screen.args.slice(-3), ['-d', '-r', name])
      assert.equal(screen.args.includes('-x'), false)
    } finally {
      closeScreen({ name })
      await rm(root, { recursive: true, force: true })
    }
  },
)
