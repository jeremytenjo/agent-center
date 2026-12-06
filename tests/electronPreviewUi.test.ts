import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  ElectronPreviewView,
  keyInput,
  mirrorPoint,
  modifierBits,
  type ElectronPreviewState,
} from '../src/components/ElectronPreview/ElectronPreviewPanel'
import type { ElectronPreviewView as PreviewView } from '../src/server/electronPreview/electronPreview'
import { projectElectronPanelAvailability } from '../src/lib/projectStartup/projectStartup'

const preview = (change: Partial<PreviewView> = {}): PreviewView => ({
  workspaceId: 'main',
  status: 'stopped',
  message: null,
  log: '',
  startedAt: null,
  targets: [],
  targetId: null,
  ...change,
})
const electron: ElectronPreviewState['app'] = {
  electron: true,
  name: 'agent-center',
  launch: { kind: 'npm-script', script: 'desktop', command: 'tsx desktop/start.ts' },
  message: null,
}
const render = (state: ElectronPreviewState, hasFrame = false) =>
  renderToStaticMarkup(
    createElement(ElectronPreviewView, {
      state,
      pending: null,
      actionError: null,
      hasFrame,
      onAction: () => undefined,
      mirror: createElement('div', { 'data-testid': 'mirror' }),
    }),
  )

test('panel points map into the app through the letterboxed frame', () => {
  // An 800x600 app shown in a 1000x600 panel is scaled to 800x600 and centered.
  const rect = { left: 100, top: 50, width: 1000, height: 600 }
  const frame = { width: 800, height: 600 }
  assert.deepEqual(mirrorPoint({ clientX: 200, clientY: 50, rect, frame }), {
    x: 0,
    y: 0,
  })
  assert.deepEqual(mirrorPoint({ clientX: 600, clientY: 350, rect, frame }), {
    x: 400,
    y: 300,
  })
  // The letterbox is outside the app.
  assert.equal(mirrorPoint({ clientX: 150, clientY: 350, rect, frame }), null)
  // A panel half the app's size halves the scale.
  assert.deepEqual(
    mirrorPoint({
      clientX: 200,
      clientY: 150,
      rect: { left: 0, top: 0, width: 400, height: 300 },
      frame,
    }),
    { x: 400, y: 300 },
  )
  assert.equal(
    mirrorPoint({ clientX: 1, clientY: 1, rect, frame: { width: 0, height: 0 } }),
    null,
  )
})

test('keys become DevTools input with text only for printable keys', () => {
  const base = {
    code: 'KeyA',
    keyCode: 65,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  }
  assert.deepEqual(keyInput('down', { ...base, key: 'a' }), {
    type: 'key',
    action: 'keyDown',
    key: 'a',
    code: 'KeyA',
    text: 'a',
    keyCode: 65,
    modifiers: 0,
  })
  const save = keyInput('down', {
    ...base,
    key: 's',
    code: 'KeyS',
    keyCode: 83,
    metaKey: true,
  })
  assert.equal(save.type === 'key' && save.action, 'rawKeyDown')
  assert.equal(save.type === 'key' && save.text, undefined)
  assert.equal(save.type === 'key' && save.modifiers, 4)
  const enter = keyInput('down', { ...base, key: 'Enter', code: 'Enter', keyCode: 13 })
  assert.equal(enter.type === 'key' && enter.text, '\r')
  assert.equal(
    keyInput('up', { ...base, key: 'a' }).type === 'key' &&
      (keyInput('up', { ...base, key: 'a' }) as { action: string }).action,
    'keyUp',
  )
  assert.equal(
    modifierBits({ altKey: true, ctrlKey: true, metaKey: true, shiftKey: true }),
    15,
  )
})

test('the panel explains projects it cannot preview', () => {
  assert.match(
    render({ app: { electron: false }, preview: preview() }),
    /Not an Electron app/,
  )
  const markup = render({
    app: {
      electron: true,
      name: 'x',
      launch: null,
      message: 'Add an npm script that starts Electron.',
    },
    preview: preview(),
  })
  assert.match(markup, /cannot start this app/)
  assert.match(markup, /Add an npm script that starts Electron/)
})

test('the panel offers one Start action when stopped', () => {
  const markup = render({ app: electron, preview: preview() })
  assert.match(markup, />Start</)
  assert.doesNotMatch(markup, />Stop</)
  assert.doesNotMatch(markup, /data-testid="mirror"/)
})

test('a running preview shows the mirror and its controls', () => {
  const markup = render(
    {
      app: electron,
      preview: preview({
        status: 'running',
        targets: [
          { id: 'a', title: 'Agent Center', url: 'http://127.0.0.1:5174/' },
          { id: 'b', title: 'Settings', url: 'http://127.0.0.1:5174/#/settings' },
        ],
        targetId: 'a',
      }),
    },
    true,
  )
  assert.match(markup, /data-testid="mirror"/)
  assert.match(markup, />Show Window</)
  assert.match(markup, />Restart</)
  assert.match(markup, />Stop</)
  assert.match(markup, />Running</)
  assert.match(markup, /aria-label="Window"/)
})

test('a starting preview shows progress and output over the mirror', () => {
  const markup = render({
    app: electron,
    preview: preview({
      status: 'starting',
      message: 'Waiting for a window…',
      log: '$ npm run desktop\n',
    }),
  })
  assert.match(markup, /Waiting for a window…/)
  assert.match(markup, /\$ npm run desktop/)
  assert.match(markup, /data-testid="mirror"/)
})

test('a failed preview shows why, its output, and Restart', () => {
  const markup = render({
    app: electron,
    preview: preview({
      status: 'error',
      message: 'The app exited with code 1.',
      log: 'Error: boom',
    }),
  })
  assert.match(markup, /The preview stopped/)
  assert.match(markup, /The app exited with code 1\./)
  assert.match(markup, /Error: boom/)
  assert.match(markup, />Restart</)
})

test('project startup restores preview availability until live detection returns', () => {
  assert.equal(projectElectronPanelAvailability({ savedPanel: false }).available, false)
  assert.equal(projectElectronPanelAvailability({ savedPanel: true }).available, true)
  assert.equal(
    projectElectronPanelAvailability({ savedCapability: true, savedPanel: false })
      .available,
    true,
  )
  assert.equal(
    projectElectronPanelAvailability({ savedCapability: false, savedPanel: true })
      .available,
    false,
  )
  assert.equal(
    projectElectronPanelAvailability({
      detected: false,
      savedCapability: true,
      savedPanel: true,
    }).available,
    false,
  )
  assert.equal(
    projectElectronPanelAvailability({ detected: true, savedPanel: false }).available,
    true,
  )
})
