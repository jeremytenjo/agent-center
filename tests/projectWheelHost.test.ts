import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createWheelActivator } from '../desktop/projectWheel/activateWheelItem/activateWheelItem'
import {
  createProjectWheelOverlay,
  type OverlayWindowLike,
} from '../desktop/projectWheel/projectWheelOverlay/projectWheelOverlay'
import {
  readProjectWheelSettings,
  writeProjectWheelSettings,
} from '../desktop/projectWheel/projectWheelSettingsFile/projectWheelSettingsFile'
import { createProjectWheelShortcut } from '../desktop/projectWheel/projectWheelShortcut/projectWheelShortcut'
import {
  createProjectWheelState,
  LOGO_REFRESH_MS,
} from '../desktop/projectWheel/projectWheelState/projectWheelState'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function activator(props: { open?: string[]; launchDelay?: number } = {}) {
  const calls: string[] = []
  const windows = new Set(props.open ?? [])
  const { activate } = createWheelActivator<string>({
    projects: () => [
      { path: '/p/open', available: true },
      { path: '/p/closed', available: true },
      { path: '/p/missing', available: false },
    ],
    findWindow: (directory) =>
      windows.has(directory) ? `window:${directory}` : undefined,
    focusWindow: (window) => calls.push(`focus ${window}`),
    launchProject: async (directory) => {
      calls.push(`launch ${directory}`)
      await wait(props.launchDelay ?? 0)
      windows.add(directory)
    },
    openProjects: async () => void calls.push('projects'),
    openGlobalPage: async (page) => void calls.push(`global ${page}`),
    requestNewProject: async () => void calls.push('new project'),
    requestExistingProject: async () => void calls.push('existing project'),
  })
  return { activate, calls }
}

test('an open project window is focused, never launched again', async () => {
  const { activate, calls } = activator({ open: ['/p/open'] })
  assert.deepEqual((await activate('/p/open')).activation, {
    kind: 'focused',
    directory: '/p/open',
  })
  assert.deepEqual(calls, ['focus window:/p/open'])
})

test('a closed project opens through the project launch', async () => {
  const { activate, calls } = activator()
  assert.deepEqual((await activate('/p/closed')).activation, {
    kind: 'launched',
    directory: '/p/closed',
  })
  assert.deepEqual(calls, ['launch /p/closed'])
  // Once it has a window, the next activation focuses it.
  await activate('/p/closed')
  assert.deepEqual(calls, ['launch /p/closed', 'focus window:/p/closed'])
})

test('activating a project twice while it launches opens one window', async () => {
  const { activate, calls } = activator({ launchDelay: 20 })
  await Promise.all([activate('/p/closed'), activate('/p/closed')])
  assert.deepEqual(calls, ['launch /p/closed'])
})

test('wheel actions open the Projects screen, and unknown projects are refused', async () => {
  const { activate, calls } = activator()
  await activate('more-projects')
  await activate('new-project')
  await activate('add-existing-project')
  assert.deepEqual(calls, ['projects', 'new project', 'existing project'])
  await assert.rejects(activate('/p/missing'), /not registered or is unavailable/)
  await assert.rejects(activate('/p/elsewhere'), /not registered or is unavailable/)
})

test('floating wheel shortcuts open their global Agent Center destinations', async () => {
  const { activate, calls } = activator()
  await activate('open-email')
  await activate('open-assistant')
  await activate('open-browser')
  await activate('open-settings')
  assert.deepEqual(calls, [
    'global email',
    'global personal-assistant',
    'global browser',
    'global settings',
  ])
})

function fakeShortcuts(props: { taken?: string[] } = {}) {
  const registered = new Map<string, () => void>()
  return {
    registered,
    globalShortcut: {
      register: (accelerator: string, callback: () => void) => {
        if (props.taken?.includes(accelerator)) return false
        registered.set(accelerator, callback)
        return true
      },
      unregister: (accelerator: string) => void registered.delete(accelerator),
    },
  }
}

test('the shortcut registers, moves to a new accelerator and is removed when disabled', () => {
  const fake = fakeShortcuts()
  let presses = 0
  const shortcut = createProjectWheelShortcut({
    globalShortcut: fake.globalShortcut,
    onPress: () => presses++,
  })
  assert.deepEqual(
    shortcut.apply({ enabled: true, shortcut: 'option+tab' }).registration,
    {
      registered: true,
    },
  )
  assert.deepEqual([...fake.registered.keys()], ['Alt+Tab'])
  fake.registered.get('Alt+Tab')!()
  assert.equal(presses, 1)
  shortcut.apply({ enabled: true, shortcut: 'Control+Space' })
  assert.deepEqual([...fake.registered.keys()], ['Control+Space'])
  assert.deepEqual(
    shortcut.apply({ enabled: false, shortcut: 'Control+Space' }).registration,
    {
      registered: false,
    },
  )
  assert.equal(fake.registered.size, 0)
  shortcut.apply({ enabled: true, shortcut: 'Alt+Tab' })
  shortcut.dispose()
  assert.equal(fake.registered.size, 0)
})

test('a shortcut another app holds, or an invalid one, reports why it is not registered', () => {
  const fake = fakeShortcuts({ taken: ['Alt+Tab'] })
  const shortcut = createProjectWheelShortcut({
    globalShortcut: fake.globalShortcut,
    onPress: () => undefined,
  })
  const taken = shortcut.apply({ enabled: true, shortcut: 'Alt+Tab' }).registration
  assert.equal(taken.registered, false)
  assert.match(taken.error ?? '', /already uses this shortcut/)
  const invalid = shortcut.apply({ enabled: true, shortcut: 'Alt+Hyper' }).registration
  assert.equal(invalid.registered, false)
  assert.ok(invalid.error)
  const throwing = createProjectWheelShortcut({
    globalShortcut: {
      register: () => {
        throw new Error('Failed to parse accelerator')
      },
      unregister: () => undefined,
    },
    onPress: () => undefined,
  })
  assert.deepEqual(throwing.apply({ enabled: true, shortcut: 'Alt+Tab' }).registration, {
    registered: false,
    error: 'Failed to parse accelerator',
  })
})

function fakeOverlayWindow() {
  const calls: string[] = []
  const sent: { channel: string; args: unknown[] }[] = []
  let blur: (() => void) | undefined
  let destroyed = false
  let visible = false
  const window: OverlayWindowLike = {
    isDestroyed: () => destroyed,
    isVisible: () => visible,
    setBounds: (bounds) =>
      calls.push(`bounds ${bounds.x},${bounds.y},${bounds.width}x${bounds.height}`),
    show: () => {
      visible = true
      calls.push('show')
    },
    focus: () => calls.push('focus'),
    hide: () => {
      visible = false
      calls.push('hide')
    },
    destroy: () => {
      destroyed = true
      calls.push('destroy')
    },
    on: (_event, listener) => {
      blur = listener
    },
    webContents: { send: (channel, ...args) => void sent.push({ channel, args }) },
  }
  return { window, calls, sent, blur: () => blur?.() }
}

function overlay(props: { closeDelayMs?: number; stale?: () => boolean } = {}) {
  const windows: ReturnType<typeof fakeOverlayWindow>[] = []
  const closed: number[] = []
  const controller = createProjectWheelOverlay({
    createWindow: () => {
      const fake = fakeOverlayWindow()
      windows.push(fake)
      return { window: fake.window, ready: Promise.resolve() }
    },
    cursorDisplay: () => ({
      cursor: { x: 2100, y: 300 },
      bounds: { x: 1440, y: 0, width: 1920, height: 1080 },
    }),
    closeDelayMs: props.closeDelayMs ?? 5,
    ...(props.stale ? { stale: props.stale } : {}),
    onClose: () => closed.push(Date.now()),
  })
  return { controller, windows, closed }
}

const snapshot = { projects: [] }

test('the overlay opens over the cursor’s display with the cursor in window coordinates', async () => {
  const { controller, windows } = overlay()
  await controller.open({ snapshot, holdModifiers: ['alt'] })
  const [fake] = windows
  assert.deepEqual(fake!.calls, ['bounds 1440,0,1920x1080', 'show', 'focus'])
  assert.deepEqual(fake!.sent[0], {
    channel: 'projectWheel:open',
    args: [
      {
        snapshot,
        cursor: { x: 660, y: 300 },
        size: { width: 1920, height: 1080 },
        holdModifiers: ['alt'],
      },
    ],
  })
  assert.equal(controller.isOpen(), true)
  assert.equal(controller.owns(fake!.window.webContents), true)
  assert.equal(controller.owns({}), false)
})

test('closing fades the wheel out, then hides the kept window', async () => {
  const { controller, windows, closed } = overlay()
  await controller.open({ snapshot, holdModifiers: [] })
  controller.close()
  controller.close()
  const [fake] = windows
  assert.equal(controller.isOpen(), false)
  assert.equal(closed.length, 1)
  assert.equal(fake!.sent.at(-1)!.channel, 'projectWheel:close')
  assert.ok(!fake!.calls.includes('hide'))
  await wait(15)
  assert.equal(fake!.calls.at(-1), 'hide')
  // The window is reused for the next opening.
  await controller.open({ snapshot, holdModifiers: [] })
  assert.equal(windows.length, 1)
})

test('losing focus dismisses the wheel, and reopening during the fade keeps it shown', async () => {
  const { controller, windows } = overlay({ closeDelayMs: 20 })
  await controller.open({ snapshot, holdModifiers: [] })
  windows[0]!.blur()
  assert.equal(controller.isOpen(), false)
  await controller.open({ snapshot, holdModifiers: [] })
  await wait(30)
  assert.equal(controller.isOpen(), true)
  assert.ok(!windows[0]!.calls.includes('hide'))
})

test('state and cycling reach only an open wheel, and a stale page is rebuilt', async () => {
  let stale = false
  const { controller, windows } = overlay({ stale: () => stale })
  controller.prepare()
  controller.update(snapshot)
  controller.cycle(1)
  assert.equal(windows[0]!.sent.length, 0)
  await controller.open({ snapshot, holdModifiers: [] })
  controller.update(snapshot)
  controller.cycle(-1)
  assert.deepEqual(
    windows[0]!.sent.map((message) => message.channel),
    ['projectWheel:open', 'projectWheel:state', 'projectWheel:cycle'],
  )
  controller.close()
  stale = true
  await controller.open({ snapshot, holdModifiers: [] })
  assert.equal(windows.length, 2)
  assert.ok(windows[0]!.calls.includes('destroy'))
  controller.dispose()
  assert.ok(windows[1]!.calls.includes('destroy'))
})

test('the wheel state follows the registry order and reads logos and the inbox in the background', async () => {
  let clock = 0
  let logoReads = 0
  let changes = 0
  let attention = new Set<string>()
  const state = createProjectWheelState({
    projects: () => [
      { name: 'Zeta', path: '/p/zeta', available: true },
      { name: 'Alpha', path: '/p/alpha', available: true },
      { name: 'Gone', path: '/p/gone', available: false },
    ],
    windowState: (directory) => (directory === '/p/alpha' ? 'minimized' : 'closed'),
    runningAgents: (directory) => (directory === '/p/zeta' ? 3 : 0),
    readLogo: async (directory) => {
      logoReads++
      return directory === '/p/zeta' ? 'data:image/png;base64,AAAA' : undefined
    },
    attention: async () => attention,
    onChange: () => changes++,
    now: () => clock,
  })
  assert.deepEqual(state.snapshot().snapshot.projects, [
    {
      id: '/p/zeta',
      name: 'Zeta',
      windowState: 'closed',
      runningAgents: 3,
      needsAttention: false,
    },
    {
      id: '/p/alpha',
      name: 'Alpha',
      windowState: 'minimized',
      runningAgents: 0,
      needsAttention: false,
    },
  ])
  await state.refresh()
  assert.equal(logoReads, 2)
  assert.equal(changes, 1)
  assert.equal(state.snapshot().snapshot.projects[0]!.logo, 'data:image/png;base64,AAAA')
  // Logos are cached until they are due again; the inbox is read every time.
  attention = new Set(['/p/alpha'])
  await state.refresh()
  assert.equal(logoReads, 2)
  assert.equal(changes, 2)
  assert.equal(state.snapshot().snapshot.projects[1]!.needsAttention, true)
  await state.refresh()
  assert.equal(changes, 2)
  clock += LOGO_REFRESH_MS
  await state.refresh()
  assert.equal(logoReads, 4)
  assert.equal(changes, 2)
})

test('Project Wheel settings default, save normalized, and refuse invalid shortcuts', () => {
  const root = mkdtempSync(join(tmpdir(), 'project-wheel-settings-'))
  assert.deepEqual(readProjectWheelSettings({ root }).settings, {
    enabled: true,
    shortcut: 'Shift+Space',
    openAtLogin: true,
  })
  writeProjectWheelSettings({
    root,
    settings: { enabled: false, shortcut: 'shift+cmd+k' },
  })
  assert.deepEqual(readProjectWheelSettings({ root }).settings, {
    enabled: false,
    shortcut: 'Command+Shift+K',
    openAtLogin: true,
  })
  writeProjectWheelSettings({
    root,
    settings: { enabled: true, shortcut: 'Shift+Space', openAtLogin: false },
  })
  assert.equal(readProjectWheelSettings({ root }).settings.openAtLogin, false)
  assert.throws(() =>
    writeProjectWheelSettings({
      root,
      settings: { enabled: true, shortcut: 'Alt+Escape' },
    }),
  )
  assert.throws(() =>
    writeProjectWheelSettings({
      root,
      settings: { enabled: true, shortcut: 'Alt+K', x: 1 },
    }),
  )
  const file = join(root, '.agent-center', 'project-wheel.json')
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).shortcut, 'Shift+Space')
  mkdirSync(join(root, '.agent-center'), { recursive: true })
  writeFileSync(file, '{ not json')
  assert.equal(readProjectWheelSettings({ root }).settings.shortcut, 'Shift+Space')
})
