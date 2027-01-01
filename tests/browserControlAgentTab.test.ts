import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { openAgentBrowserTabWithFactory } from '../desktop/previewViews/openAgentBrowserTab/openAgentBrowserTab'
import type { AppWindow } from '../desktop/appWindows/appWindow'

function createFakeView() {
  const events = new EventEmitter()
  let destroyed = false
  let visible = true
  let bounds = { x: 0, y: 0, width: 0, height: 0 }
  const loadedUrls: string[] = []
  const view = {
    webContents: {
      loadURL: async (url: string) => {
        loadedUrls.push(url)
      },
      isDestroyed: () => destroyed,
      close: () => {
        destroyed = true
        events.emit('destroyed')
      },
      once: (event: string, listener: () => void) => events.once(event, listener),
    },
    setBounds: (next: typeof bounds) => {
      bounds = next
    },
    getBounds: () => bounds,
    setVisible: (next: boolean) => {
      visible = next
    },
    getVisible: () => visible,
  }
  return { view, loadedUrls, destroy: () => view.webContents.close() }
}

function createFakeTarget(
  props: { onSend?: (channel: string, payload: unknown) => void } = {},
) {
  const attached: unknown[] = []
  const detached: unknown[] = []
  const views = new Map<string, unknown>()
  const pendingPopups = new Map<string, unknown>()
  const target = {
    closing: false,
    views,
    pendingPopups,
    window: {
      isDestroyed: () => false,
      webContents: {
        send: (channel: string, payload: unknown) => props.onSend?.(channel, payload),
      },
      contentView: {
        addChildView: (view: unknown) => attached.push(view),
        removeChildView: (view: unknown) => detached.push(view),
      },
    },
  }
  return {
    target: target as unknown as AppWindow,
    views,
    pendingPopups,
    attached,
    detached,
  }
}

test('openAgentBrowserTab falls back to a hidden background tab when no Browser panel is mounted', async () => {
  const fake = createFakeView()
  const { target, views, pendingPopups, attached, detached } = createFakeTarget()

  const { tabId } = await openAgentBrowserTabWithFactory(target, {
    url: 'https://bsky.app/settings/app-passwords',
    session: {} as never,
    adoptWaitMs: 20,
    createView: () => fake.view as never,
  })

  assert.match(tabId, /^agent-tab-/)
  assert.equal(pendingPopups.size, 0)
  assert.equal(views.get(tabId), fake.view)
  assert.equal(attached.length, 1)
  assert.equal(fake.view.getVisible(), false)
  assert.deepEqual(fake.view.getBounds(), { x: 0, y: 0, width: 1280, height: 800 })
  assert.deepEqual(fake.loadedUrls, ['https://bsky.app/settings/app-passwords'])

  fake.destroy()
  assert.equal(views.has(tabId), false)
  assert.equal(detached.length, 1)
})

test('openAgentBrowserTab returns the renderer tab id when a mounted Browser panel adopts it', async () => {
  const fake = createFakeView()
  const { target, views, attached } = createFakeTarget({
    onSend: (channel, payload) => {
      if (channel !== 'preview:agent-tab') return
      const { panelId } = payload as { panelId: string }
      const pending = target.pendingPopups.get(panelId)
      if (pending) {
        target.pendingPopups.delete(panelId)
        views.set(`global-website-${panelId}`, pending)
      }
    },
  })

  const { tabId } = await openAgentBrowserTabWithFactory(target, {
    url: 'https://dev.to/settings/extensions',
    session: {} as never,
    adoptWaitMs: 200,
    createView: () => fake.view as never,
  })

  assert.match(tabId, /^global-website-/)
  assert.equal(attached.length, 0)
})

test('Home/Global windows always receive a browserControlToken for agent-center-browser', async () => {
  const source = await readFile(
    join(process.cwd(), 'desktop/projectWindows/projectWindows.ts'),
    'utf8',
  )
  assert.doesNotMatch(source, /browserControlToken\s*=\s*isHome\s*\?\s*undefined/)
  assert.match(source, /const browserControlToken = randomBytes\(24\)\.toString\('hex'\)/)
})
