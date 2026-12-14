import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'

import { ERROR_CODES, AgentCenterError } from '../../core/errors/AgentCenterError'
import {
  detectElectronApp,
  type ElectronLaunch,
} from '../../core/repositories/electronApp/electronApp'
import { linkWorkspaceDependencies } from '../../core/repositories/workspaceDependencies/workspaceDependencies'

/**
 * The Electron Preview panel: start a workspace's Electron app with its own
 * user data folder and remote debugging, mirror its window through the
 * DevTools Protocol screencast, and send the panel's mouse and keyboard input
 * back. The app is a separate process; macOS cannot place its window inside a
 * panel, so the panel shows frames and Show Window raises the real window.
 */
export type ElectronPreviewStatus = 'stopped' | 'starting' | 'running' | 'error'
export type ElectronPreviewTarget = { id: string; title: string; url: string }
export type ElectronPreviewView = {
  workspaceId: string
  status: ElectronPreviewStatus
  message: string | null
  log: string
  startedAt: number | null
  targets: ElectronPreviewTarget[]
  targetId: string | null
}
export type ElectronPreviewFrame = {
  data: string
  width: number
  height: number
  at: number
}
export type ElectronPreviewEvent =
  | { type: 'status'; preview: ElectronPreviewView }
  | { type: 'frame'; frame: ElectronPreviewFrame }
export type ElectronPreviewInput =
  | {
      type: 'mouse'
      action: 'mousePressed' | 'mouseReleased' | 'mouseMoved' | 'mouseWheel'
      x: number
      y: number
      button?: 'none' | 'left' | 'middle' | 'right'
      clickCount?: number
      deltaX?: number
      deltaY?: number
      modifiers?: number
    }
  | {
      type: 'key'
      action: 'keyDown' | 'keyUp' | 'rawKeyDown' | 'char'
      key?: string
      code?: string
      text?: string
      keyCode?: number
      modifiers?: number
    }
  | { type: 'text'; text: string }

type Listener = (event: ElectronPreviewEvent) => void
type Cdp = {
  send: (method: string, params?: Record<string, unknown>) => Promise<any>
  close: () => void
}
type Preview = ElectronPreviewView & {
  checkout: string
  child?: ChildProcess
  port?: number
  cdp?: Cdp
  frame?: ElectronPreviewFrame
  generation: number
}

const logLimit = 8000
const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  )
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen({ port: 0, host: '127.0.0.1' }, () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

/**
 * The command, arguments, and environment that start the app. The host's own
 * Agent Center variables and ELECTRON_RUN_AS_NODE never reach the preview, so
 * an Agent Center preview cannot open the host's projects or settings.
 */
export function electronLaunchPlan(props: {
  checkout: string
  launch: ElectronLaunch
  port: number
  userData: string
  env: NodeJS.ProcessEnv
}): { command: string; args: string[]; env: NodeJS.ProcessEnv } {
  const switches = [
    `--remote-debugging-port=${props.port}`,
    `--user-data-dir=${props.userData}`,
  ]
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(props.env)) {
    if (key.startsWith('AC_') || key.startsWith('AGENT_CENTER_')) continue
    if (key === 'ELECTRON_RUN_AS_NODE' || key === 'PORT') continue
    env[key] = value
  }
  env.AGENT_CENTER_USER_DATA = props.userData
  if (props.launch.kind === 'npm-script')
    return {
      command: process.platform === 'win32' ? 'npm.cmd' : 'npm',
      args: ['run', props.launch.script, '--', ...switches],
      env,
    }
  return {
    command: join(
      props.checkout,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'electron.cmd' : 'electron',
    ),
    args: ['.', ...switches],
    env,
  }
}

function connectCdp(props: {
  url: string
  onEvent: (method: string, params: any) => void
  onClose: () => void
}): Promise<Cdp> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(props.url)
    let next = 1
    let opened = false
    const pending = new Map<
      number,
      { resolve: (value: any) => void; reject: (error: Error) => void }
    >()
    socket.addEventListener('open', () => {
      opened = true
      resolve({
        send: (method, params) =>
          new Promise((done, fail) => {
            if (socket.readyState !== WebSocket.OPEN) {
              fail(new Error('The preview connection is closed.'))
              return
            }
            const id = next++
            pending.set(id, { resolve: done, reject: fail })
            socket.send(JSON.stringify({ id, method, params: params ?? {} }))
          }),
        close: () => socket.close(),
      })
    })
    socket.addEventListener('message', (event) => {
      let message: {
        id?: number
        method?: string
        params?: unknown
        result?: unknown
        error?: { message?: string }
      }
      try {
        message = JSON.parse(String(event.data))
      } catch {
        return
      }
      if (typeof message.id === 'number') {
        const request = pending.get(message.id)
        pending.delete(message.id)
        if (message.error)
          request?.reject(new Error(message.error.message ?? 'Request failed.'))
        else request?.resolve(message.result)
        return
      }
      if (message.method) props.onEvent(message.method, message.params)
    })
    socket.addEventListener('close', () => {
      pending.forEach((request) =>
        request.reject(new Error('The preview connection closed.')),
      )
      pending.clear()
      if (opened) props.onClose()
      else reject(new Error('Could not connect to the app’s debugging port.'))
    })
    socket.addEventListener('error', () => undefined)
  })
}

async function sameLock(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all(
    [a, b].map((dir) =>
      readFile(join(dir, 'package-lock.json'), 'utf8').catch(() => null),
    ),
  )
  return left !== null && left === right
}

export function createElectronPreviews(props: {
  root: string
  /** Where each workspace's preview keeps its user data. */
  dataRoot?: string
  /** How long to wait for the app to open a window. */
  startTimeoutMs?: number
  install?: (props: { checkout: string; log: (text: string) => void }) => Promise<void>
}) {
  const dataRoot = props.dataRoot ?? join(props.root, '.agent-center', 'electron-preview')
  const startTimeoutMs = props.startTimeoutMs ?? 120_000
  const previews = new Map<string, Preview>()
  const listeners = new Map<string, Set<Listener>>()

  const view = (preview: Preview): ElectronPreviewView => ({
    workspaceId: preview.workspaceId,
    status: preview.status,
    message: preview.message,
    log: preview.log,
    startedAt: preview.startedAt,
    targets: preview.targets,
    targetId: preview.targetId,
  })
  const stopped = (workspaceId: string): ElectronPreviewView => ({
    workspaceId,
    status: 'stopped',
    message: null,
    log: '',
    startedAt: null,
    targets: [],
    targetId: null,
  })
  const emit = (workspaceId: string, event: ElectronPreviewEvent): void => {
    listeners.get(workspaceId)?.forEach((listener) => {
      try {
        listener(event)
      } catch {
        /* A closed stream must not stop the others. */
      }
    })
  }
  const update = (preview: Preview, change: Partial<Preview>): void => {
    Object.assign(preview, change)
    emit(preview.workspaceId, { type: 'status', preview: view(preview) })
  }
  const appendLog = (preview: Preview, text: string): void => {
    preview.log = (preview.log + text).slice(-logLimit)
  }

  const npmCi = (input: {
    checkout: string
    log: (text: string) => void
  }): Promise<void> =>
    new Promise((resolve, reject) => {
      input.log('$ npm ci\n')
      const child = spawn(
        process.platform === 'win32' ? 'npm.cmd' : 'npm',
        ['ci', '--no-audit', '--no-fund'],
        {
          cwd: input.checkout,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      child.stdout?.on('data', (chunk: Buffer) => input.log(chunk.toString()))
      child.stderr?.on('data', (chunk: Buffer) => input.log(chunk.toString()))
      child.once('error', reject)
      child.once('exit', (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`npm ci failed with exit code ${code}.`)),
      )
    })

  /** Link the main checkout's dependencies when the lock file matches; otherwise install. */
  const ensureDependencies = async (preview: Preview): Promise<void> => {
    if (await exists(join(preview.checkout, 'node_modules'))) return
    const log = (text: string) => appendLog(preview, text)
    if (
      preview.checkout !== props.root &&
      (await exists(join(props.root, 'node_modules'))) &&
      (await sameLock(props.root, preview.checkout))
    ) {
      await linkWorkspaceDependencies({ root: props.root, workspace: preview.checkout })
      return
    }
    await (props.install ?? npmCi)({ checkout: preview.checkout, log })
  }

  const killGroup = (child: ChildProcess, signal: NodeJS.Signals): void => {
    try {
      if (child.pid && process.platform !== 'win32') process.kill(-child.pid, signal)
      else child.kill(signal)
    } catch {
      /* Already exited. */
    }
  }

  const connect = async (
    preview: Preview,
    target: { id: string; webSocketDebuggerUrl: string },
  ): Promise<void> => {
    const generation = preview.generation
    const cdp = await connectCdp({
      url: target.webSocketDebuggerUrl,
      onEvent: (method, params) => {
        if (method !== 'Page.screencastFrame' || preview.cdp !== cdp) return
        void cdp
          .send('Page.screencastFrameAck', { sessionId: params.sessionId })
          .catch(() => undefined)
        const frame: ElectronPreviewFrame = {
          data: String(params.data),
          width: Number(params.metadata?.deviceWidth) || 0,
          height: Number(params.metadata?.deviceHeight) || 0,
          at: Date.now(),
        }
        preview.frame = frame
        emit(preview.workspaceId, { type: 'frame', frame })
      },
      onClose: () => {
        if (preview.cdp !== cdp) return
        preview.cdp = undefined
        preview.frame = undefined
        // The window closed or reloaded into a new target: wait for the next one.
        if (
          preview.child &&
          preview.generation === generation &&
          preview.status !== 'stopped'
        ) {
          update(preview, {
            status: 'starting',
            message: 'Waiting for a window…',
            targetId: null,
          })
          void attach(preview, generation)
        }
      },
    })
    if (preview.generation !== generation || !preview.child) {
      cdp.close()
      return
    }
    preview.cdp = cdp
    await cdp.send('Page.enable')
    await cdp
      .send('Emulation.setFocusEmulationEnabled', { enabled: true })
      .catch(() => undefined)
    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 70,
      everyNthFrame: 1,
    })
    update(preview, { status: 'running', message: null, targetId: target.id })
  }

  const listTargets = async (
    port: number,
  ): Promise<(ElectronPreviewTarget & { webSocketDebuggerUrl: string })[]> => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(1500),
    })
    const targets = (await response.json()) as {
      id: string
      type: string
      title: string
      url: string
      webSocketDebuggerUrl?: string
    }[]
    return targets
      .filter(
        (target) =>
          target.type === 'page' &&
          !target.url.startsWith('devtools://') &&
          Boolean(target.webSocketDebuggerUrl),
      )
      .map((target) => ({
        id: target.id,
        title: target.title,
        url: target.url,
        webSocketDebuggerUrl: target.webSocketDebuggerUrl ?? '',
      }))
  }

  /** Waits for the app to open a window, then mirrors it. */
  const attach = async (preview: Preview, generation: number): Promise<void> => {
    const deadline = Date.now() + startTimeoutMs
    while (preview.generation === generation && preview.child && Date.now() < deadline) {
      const pages = preview.port ? await listTargets(preview.port).catch(() => []) : []
      if (pages.length) {
        preview.targets = pages.map(({ id, title, url }) => ({ id, title, url }))
        const target = pages.find((page) => page.id === preview.targetId) ?? pages[0]
        try {
          await connect(preview, target)
          return
        } catch (error) {
          appendLog(
            preview,
            `${error instanceof Error ? error.message : String(error)}\n`,
          )
        }
      }
      await delay(500)
    }
    if (preview.generation === generation && preview.child && !preview.cdp)
      update(preview, {
        status: 'error',
        message:
          'The app is running but never opened a window on its debugging port. Make sure its start script passes extra arguments on to Electron.',
      })
  }

  const get = (workspaceId: string): ElectronPreviewView => {
    const preview = previews.get(workspaceId)
    return preview ? view(preview) : stopped(workspaceId)
  }

  const start = async (input: {
    workspaceId: string
    checkout: string
  }): Promise<ElectronPreviewView> => {
    const existing = previews.get(input.workspaceId)
    if (existing && (existing.status === 'running' || existing.status === 'starting'))
      return view(existing)
    // An app that errored without exiting (no window on its debugging port) is
    // still running; stop it so a new start never leaves a second copy behind.
    if (existing?.child) await stop(input.workspaceId)
    const app = await detectElectronApp({ root: input.checkout })
    if (!app.electron)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          'This workspace is not an Electron app: its package.json does not depend on electron.',
      })
    if (!app.launch)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          app.message ?? 'Agent Center cannot tell how to start this Electron app.',
      })
    const preview: Preview = {
      ...stopped(input.workspaceId),
      checkout: input.checkout,
      status: 'starting',
      startedAt: Date.now(),
      generation: (existing?.generation ?? 0) + 1,
    }
    previews.set(input.workspaceId, preview)
    update(preview, { message: 'Preparing dependencies…' })
    const generation = preview.generation
    try {
      await ensureDependencies(preview)
      if (preview.generation !== generation) return view(preview)
      const port = await freePort()
      const userData = join(
        dataRoot,
        createHash('sha256').update(input.checkout).digest('hex').slice(0, 16),
        'user-data',
      )
      await mkdir(userData, { recursive: true, mode: 0o700 })
      const plan = electronLaunchPlan({
        checkout: input.checkout,
        launch: app.launch,
        port,
        userData,
        env: process.env,
      })
      appendLog(preview, `$ ${[plan.command, ...plan.args].join(' ')}\n`)
      const child = spawn(plan.command, plan.args, {
        cwd: input.checkout,
        env: plan.env,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      preview.child = child
      preview.port = port
      child.stdout?.on('data', (chunk: Buffer) => appendLog(preview, chunk.toString()))
      child.stderr?.on('data', (chunk: Buffer) => appendLog(preview, chunk.toString()))
      child.once('error', (error) => {
        if (preview.child !== child) return
        preview.child = undefined
        update(preview, { status: 'error', message: error.message })
      })
      child.once('exit', (code, signal) => {
        if (preview.child !== child) return
        preview.child = undefined
        preview.cdp?.close()
        preview.cdp = undefined
        if (preview.status === 'stopped') return
        update(preview, {
          status: 'error',
          message: `The app exited${signal ? ` (${signal})` : ` with code ${code ?? 'unknown'}`}. Its output is below.`,
          targets: [],
          targetId: null,
        })
      })
      update(preview, { message: 'Waiting for a window…' })
      void attach(preview, generation)
    } catch (error) {
      update(preview, {
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
      })
    }
    return view(preview)
  }

  const stop = async (workspaceId: string): Promise<ElectronPreviewView> => {
    const preview = previews.get(workspaceId)
    if (!preview) return stopped(workspaceId)
    preview.generation += 1
    const child = preview.child
    preview.cdp?.close()
    preview.cdp = undefined
    preview.frame = undefined
    update(preview, { status: 'stopped', message: null, targets: [], targetId: null })
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
      killGroup(child, 'SIGTERM')
      const timer = setTimeout(() => killGroup(child, 'SIGKILL'), 5000)
      await exited
      clearTimeout(timer)
    }
    preview.child = undefined
    return view(preview)
  }

  const running = (workspaceId: string): Preview & { cdp: Cdp } => {
    const preview = previews.get(workspaceId)
    if (!preview?.cdp)
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: 'The Electron preview is not showing a window yet.',
      })
    return preview as Preview & { cdp: Cdp }
  }

  return {
    get,
    start,
    stop,
    restart: async (input: { workspaceId: string; checkout: string }) => {
      await stop(input.workspaceId)
      return start(input)
    },
    /** Raises the real app window, for native menus and dialogs the mirror cannot show. */
    show: async (workspaceId: string): Promise<void> => {
      const preview = running(workspaceId)
      await preview.cdp.send('Page.bringToFront')
    },
    selectTarget: async (
      workspaceId: string,
      targetId: string,
    ): Promise<ElectronPreviewView> => {
      const preview = previews.get(workspaceId)
      if (!preview?.child || !preview.port)
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: 'Start the Electron preview first.',
        })
      const pages = await listTargets(preview.port)
      const target = pages.find((page) => page.id === targetId)
      if (!target)
        throw new AgentCenterError({
          code: ERROR_CODES.selectionNotFound,
          message: 'That window is no longer open.',
        })
      const previous = preview.cdp
      preview.cdp = undefined
      previous?.close()
      preview.targets = pages.map(({ id, title, url }) => ({ id, title, url }))
      await connect(preview, target)
      return view(preview)
    },
    input: async (workspaceId: string, event: ElectronPreviewInput): Promise<void> => {
      const { cdp } = running(workspaceId)
      if (event.type === 'mouse') {
        await cdp.send('Input.dispatchMouseEvent', {
          type: event.action,
          x: event.x,
          y: event.y,
          button: event.button ?? 'none',
          clickCount: event.clickCount ?? 0,
          deltaX: event.deltaX ?? 0,
          deltaY: event.deltaY ?? 0,
          modifiers: event.modifiers ?? 0,
        })
        return
      }
      if (event.type === 'key') {
        await cdp.send('Input.dispatchKeyEvent', {
          type: event.action,
          ...(event.key !== undefined ? { key: event.key } : {}),
          ...(event.code !== undefined ? { code: event.code } : {}),
          ...(event.text !== undefined
            ? { text: event.text, unmodifiedText: event.text }
            : {}),
          ...(event.keyCode !== undefined
            ? {
                windowsVirtualKeyCode: event.keyCode,
                nativeVirtualKeyCode: event.keyCode,
              }
            : {}),
          modifiers: event.modifiers ?? 0,
        })
        return
      }
      await cdp.send('Input.insertText', { text: event.text })
    },
    /** Streams status and frames; the current status and last frame arrive first. */
    subscribe: (workspaceId: string, listener: Listener): (() => void) => {
      const set = listeners.get(workspaceId) ?? new Set<Listener>()
      set.add(listener)
      listeners.set(workspaceId, set)
      listener({ type: 'status', preview: get(workspaceId) })
      const frame = previews.get(workspaceId)?.frame
      if (frame) listener({ type: 'frame', frame })
      return () => {
        set.delete(listener)
        if (!set.size) listeners.delete(workspaceId)
      }
    },
    /** Stops every preview; called when the project server shuts down. */
    close: (): void => {
      previews.forEach((preview) => {
        preview.generation += 1
        preview.cdp?.close()
        if (preview.child) killGroup(preview.child, 'SIGTERM')
        preview.child = undefined
        preview.status = 'stopped'
      })
    },
  }
}
