import assert from 'node:assert/strict'
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { detectElectronApp } from '../src/core/repositories/electronApp/electronApp'
import {
  createElectronPreviews,
  electronLaunchPlan,
  type ElectronPreviewEvent,
} from '../src/server/electronPreview/electronPreview'

/**
 * A stand-in for Electron: it serves /json/list and a DevTools Protocol
 * WebSocket on the --remote-debugging-port it is given, answers every command,
 * sends a screencast frame, and logs the commands it receives.
 */
const fakeElectron = String.raw`
const http = require('node:http')
const crypto = require('node:crypto')
const fs = require('node:fs')
const arg = (name) => (process.argv.find((value) => value.startsWith(name + '=')) || '').slice(name.length + 1)
const port = Number(arg('--remote-debugging-port'))
fs.writeFileSync('launch.json', JSON.stringify({ pid: process.pid, args: process.argv.slice(2), env: process.env }))
const log = (line) => fs.appendFileSync('calls.log', line + '\n')
const encode = (text) => {
  const payload = Buffer.from(text)
  const head = payload.length < 126 ? Buffer.from([0x81, payload.length])
    : (() => { const b = Buffer.alloc(4); b[0] = 0x81; b[1] = 126; b.writeUInt16BE(payload.length, 2); return b })()
  return Buffer.concat([head, payload])
}
const server = http.createServer((request, response) => {
  if (request.url === '/json/list') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify([
      { id: 'devtools', type: 'page', title: 'DevTools', url: 'devtools://devtools/x', webSocketDebuggerUrl: 'ws://127.0.0.1:' + port + '/devtools/page/devtools' },
      { id: 'page-1', type: 'page', title: 'Fake window', url: 'app://index.html', webSocketDebuggerUrl: 'ws://127.0.0.1:' + port + '/devtools/page/page-1' },
    ]))
    return
  }
  response.statusCode = 404
  response.end()
})
server.on('upgrade', (request, socket) => {
  const accept = crypto.createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n')
  let buffer = Buffer.alloc(0)
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f
      let length = buffer[1] & 0x7f
      let offset = 2
      if (length === 126) { length = buffer.readUInt16BE(2); offset = 4 }
      if (buffer.length < offset + 4 + length) return
      const mask = buffer.subarray(offset, offset + 4)
      const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length)).map((byte, index) => byte ^ mask[index % 4])
      buffer = buffer.subarray(offset + 4 + length)
      if (opcode === 8) { socket.end(); return }
      const message = JSON.parse(Buffer.from(payload).toString())
      log(message.method + ' ' + JSON.stringify(message.params))
      socket.write(encode(JSON.stringify({ id: message.id, result: {} })))
      if (message.method === 'Page.startScreencast')
        socket.write(encode(JSON.stringify({ method: 'Page.screencastFrame', params: { data: 'ZmFrZQ==', sessionId: 7, metadata: { deviceWidth: 800, deviceHeight: 600 } } })))
    }
  })
})
server.listen(port, '127.0.0.1')
process.on('SIGTERM', () => process.exit(0))
`

async function electronProject(props: {
  base: string
  name: string
  script?: string
  lock?: string
  nodeModules?: boolean
}) {
  const root = join(props.base, props.name)
  await mkdir(root, { recursive: true })
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({
      name: props.name,
      devDependencies: { electron: '1.0.0' },
      scripts: { 'electron:dev': props.script ?? 'node fake-electron.cjs' },
    }),
  )
  await writeFile(
    join(root, 'package-lock.json'),
    props.lock ?? '{"lockfileVersion":3}\n',
  )
  await writeFile(join(root, 'fake-electron.cjs'), fakeElectron)
  if (props.nodeModules !== false) await mkdir(join(root, 'node_modules'))
  return root
}

function waitFor(props: {
  events: ElectronPreviewEvent[]
  check: (event: ElectronPreviewEvent) => boolean
}): Promise<ElectronPreviewEvent> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 15_000
    const poll = () => {
      const found = props.events.find(props.check)
      if (found) resolve(found)
      else if (Date.now() > deadline)
        reject(new Error('Timed out waiting for the preview.'))
      else setTimeout(poll, 50)
    }
    poll()
  })
}

test('detects Electron apps and how to start them', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-electron-')))
  const write = async (name: string, manifest: object) => {
    await mkdir(join(base, name))
    await writeFile(join(base, name, 'package.json'), JSON.stringify(manifest))
    return join(base, name)
  }
  try {
    assert.deepEqual(
      await detectElectronApp({
        root: await write('web', { dependencies: { react: '1' } }),
      }),
      { electron: false },
    )
    assert.deepEqual(await detectElectronApp({ root: join(base, 'missing') }), {
      electron: false,
    })
    const scripted = await detectElectronApp({
      root: await write('scripted', {
        name: 'scripted',
        devDependencies: { electron: '1' },
        scripts: { dev: 'vite', start: 'electron-forge start' },
      }),
    })
    assert.deepEqual(scripted.electron && scripted.launch, {
      kind: 'npm-script',
      script: 'start',
      command: 'electron-forge start',
    })
    const binary = await detectElectronApp({
      root: await write('binary', {
        devDependencies: { electron: '1' },
        main: 'main.js',
      }),
    })
    assert.deepEqual(binary.electron && binary.launch, {
      kind: 'electron-binary',
      main: 'main.js',
    })
    const unknown = await detectElectronApp({
      root: await write('unknown', { devDependencies: { electron: '1' } }),
    })
    assert.equal(unknown.electron && unknown.launch, null)
    assert.match(
      String(unknown.electron && unknown.message),
      /npm script that starts Electron/,
    )
    // Agent Center itself starts through its desktop launcher.
    const self = await detectElectronApp({ root: join(import.meta.dirname, '..') })
    assert.equal(
      self.electron && self.launch?.kind === 'npm-script' && self.launch.script,
      'desktop',
    )
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('the launch plan isolates the preview from the host', () => {
  const plan = electronLaunchPlan({
    checkout: '/work/app',
    launch: { kind: 'npm-script', script: 'desktop', command: 'tsx desktop/start.ts' },
    port: 9333,
    userData: '/data/preview',
    env: {
      PATH: '/bin',
      AC_ROOT: '/host/project',
      AGENT_CENTER_SETTINGS_ROOT: '/host/settings',
      AGENT_CENTER_GLOBAL_SETTINGS_ROOT: '/host/global',
      ELECTRON_RUN_AS_NODE: '1',
      PORT: '5174',
    },
  })
  assert.deepEqual(plan.args.slice(0, 3), ['run', 'desktop', '--'])
  assert.ok(plan.args.includes('--remote-debugging-port=9333'))
  assert.ok(plan.args.includes('--user-data-dir=/data/preview'))
  assert.deepEqual(plan.env, { PATH: '/bin', AGENT_CENTER_USER_DATA: '/data/preview' })

  const binary = electronLaunchPlan({
    checkout: '/work/app',
    launch: { kind: 'electron-binary', main: 'main.js' },
    port: 9333,
    userData: '/data/preview',
    env: {},
  })
  assert.equal(binary.command, join('/work/app', 'node_modules', '.bin', 'electron'))
  assert.equal(binary.args[0], '.')
})

test('starts, mirrors, forwards input to, and stops an Electron preview', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-electron-')))
  const priorRoot = process.env.AC_ROOT
  process.env.AC_ROOT = '/host/project'
  const root = await electronProject({ base, name: 'app' })
  const previews = createElectronPreviews({ root, dataRoot: join(base, 'data') })
  const events: ElectronPreviewEvent[] = []
  const unsubscribe = previews.subscribe('main', (event) => events.push(event))
  try {
    assert.equal(events[0]?.type === 'status' && events[0].preview.status, 'stopped')
    const started = await previews.start({ workspaceId: 'main', checkout: root })
    assert.equal(started.status, 'starting')
    await waitFor({
      events,
      check: (event) => event.type === 'status' && event.preview.status === 'running',
    })
    const frame = await waitFor({ events, check: (event) => event.type === 'frame' })
    assert.deepEqual(
      frame.type === 'frame' && { data: frame.frame.data, width: frame.frame.width },
      { data: 'ZmFrZQ==', width: 800 },
    )
    const view = previews.get('main')
    // The DevTools window is never mirrored.
    assert.deepEqual(
      view.targets.map((target) => target.id),
      ['page-1'],
    )
    assert.equal(view.targetId, 'page-1')

    await previews.input('main', {
      type: 'mouse',
      action: 'mousePressed',
      x: 10,
      y: 20,
      button: 'left',
      clickCount: 1,
    })
    await previews.input('main', { type: 'text', text: 'hello' })
    await previews.show('main')
    const calls = await readFile(join(root, 'calls.log'), 'utf8')
    assert.match(calls, /Page\.startScreencast/)
    assert.match(calls, /Page\.screencastFrameAck \{"sessionId":7\}/)
    assert.match(
      calls,
      /Input\.dispatchMouseEvent \{"type":"mousePressed","x":10,"y":20,"button":"left","clickCount":1/,
    )
    assert.match(calls, /Input\.insertText \{"text":"hello"\}/)
    assert.match(calls, /Page\.bringToFront/)

    const launch = JSON.parse(await readFile(join(root, 'launch.json'), 'utf8')) as {
      pid: number
      args: string[]
      env: Record<string, string>
    }
    const userData = launch.args.find((value) => value.startsWith('--user-data-dir='))
    assert.ok(userData?.startsWith(`--user-data-dir=${join(base, 'data')}`))
    assert.equal(launch.env.AC_ROOT, undefined)
    assert.equal(
      launch.env.AGENT_CENTER_USER_DATA,
      userData?.slice('--user-data-dir='.length),
    )

    const stopped = await previews.stop('main')
    assert.equal(stopped.status, 'stopped')
    assert.throws(() => process.kill(launch.pid, 0))
    await assert.rejects(
      previews.input('main', { type: 'text', text: 'late' }),
      /not showing a window/,
    )
  } finally {
    unsubscribe()
    previews.close()
    if (priorRoot === undefined) delete process.env.AC_ROOT
    else process.env.AC_ROOT = priorRoot
    await rm(base, { recursive: true, force: true })
  }
})

test('reports an app that exits and refuses projects without Electron', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-electron-')))
  const root = await electronProject({
    base,
    name: 'crashes',
    script: 'node crash.cjs',
  })
  await writeFile(join(root, 'crash.cjs'), "console.error('boom')\nprocess.exit(3)\n")
  const previews = createElectronPreviews({ root, dataRoot: join(base, 'data') })
  const events: ElectronPreviewEvent[] = []
  previews.subscribe('main', (event) => events.push(event))
  try {
    await previews.start({ workspaceId: 'main', checkout: root })
    const failed = await waitFor({
      events,
      check: (event) => event.type === 'status' && event.preview.status === 'error',
    })
    assert.match(
      failed.type === 'status' ? String(failed.preview.message) : '',
      /exited with code 3/,
    )
    assert.match(previews.get('main').log, /boom/)

    const web = join(base, 'web')
    await mkdir(web)
    await writeFile(join(web, 'package.json'), JSON.stringify({ name: 'web' }))
    await assert.rejects(
      previews.start({ workspaceId: 'web', checkout: web }),
      /not an Electron app/,
    )
  } finally {
    previews.close()
    await rm(base, { recursive: true, force: true })
  }
})

test('a worktree reuses dependencies only when its lock file matches', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-electron-')))
  const root = await electronProject({ base, name: 'app' })
  const same = await electronProject({ base, name: 'same', nodeModules: false })
  const changed = await electronProject({
    base,
    name: 'changed',
    nodeModules: false,
    lock: '{"lockfileVersion":3,"changed":true}\n',
  })
  const installed: string[] = []
  const previews = createElectronPreviews({
    root,
    dataRoot: join(base, 'data'),
    install: async (props) => {
      installed.push(props.checkout)
      await mkdir(join(props.checkout, 'node_modules'))
    },
  })
  try {
    await previews.start({ workspaceId: 'same', checkout: same })
    assert.equal((await lstat(join(same, 'node_modules'))).isSymbolicLink(), true)
    await previews.start({ workspaceId: 'changed', checkout: changed })
    assert.deepEqual(installed, [changed])
  } finally {
    await previews.stop('same')
    await previews.stop('changed')
    previews.close()
    await rm(base, { recursive: true, force: true })
  }
})

test('starting again stops an app that never opened a window', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-electron-')))
  const root = await electronProject({ base, name: 'silent', script: 'node silent.cjs' })
  await writeFile(
    join(root, 'silent.cjs'),
    "require('node:fs').appendFileSync('pids.log', process.pid + '\\n')\nsetInterval(() => {}, 1000)\nprocess.on('SIGTERM', () => process.exit(0))\n",
  )
  const previews = createElectronPreviews({
    root,
    dataRoot: join(base, 'data'),
    startTimeoutMs: 2_000,
  })
  const events: ElectronPreviewEvent[] = []
  previews.subscribe('main', (event) => events.push(event))
  try {
    await previews.start({ workspaceId: 'main', checkout: root })
    const failed = await waitFor({
      events,
      check: (event) => event.type === 'status' && event.preview.status === 'error',
    })
    assert.match(
      failed.type === 'status' ? String(failed.preview.message) : '',
      /never opened a window/,
    )
    const pidsFile = join(root, 'pids.log')
    const first = Number((await readFile(pidsFile, 'utf8')).trim())
    process.kill(first, 0)

    await previews.start({ workspaceId: 'main', checkout: root })
    assert.throws(() => process.kill(first, 0))
  } finally {
    await previews.stop('main')
    previews.close()
    await rm(base, { recursive: true, force: true })
  }
})
