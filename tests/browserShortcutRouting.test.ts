import assert from 'node:assert/strict'
import test from 'node:test'
import type { DockviewApi, IDockviewPanel } from 'dockview-react'

import { closeActiveTabInWindow, type AppWindow } from '../desktop/appWindows/appWindow'
import {
  GLOBAL_BROWSER_PREVIEW_PREFIX,
  isEventForOtherBrowser,
  isGlobalPreviewId,
  newTabGroup,
  tabToClose,
} from '../src/modules/browser/lib/browserNewTab/browserNewTab'

function fakeAppWindow(props: { focusedPreviewId?: string }) {
  const sent: { channel: string; payload?: unknown }[] = []
  let focusedWindow = false
  const views = new Map<
    string,
    AppWindow['views'] extends Map<string, infer V> ? V : never
  >()
  for (const id of ['workspace-main-p1', 'workspace-global-g1']) {
    views.set(id, {
      webContents: {
        isDestroyed: () => false,
        isFocused: () => props.focusedPreviewId === id,
      },
    } as never)
  }
  const target = {
    window: {
      isDestroyed: () => false,
      webContents: {
        focus: () => {
          focusedWindow = true
        },
        send: (channel: string, payload?: unknown) => {
          sent.push({ channel, payload })
        },
      },
    },
    views,
  } as unknown as AppWindow
  return { target, sent, wasWindowFocused: () => focusedWindow }
}

test('closeActiveTabInWindow sends preview:close-tab-request with the focused preview id', () => {
  const { target, sent, wasWindowFocused } = fakeAppWindow({
    focusedPreviewId: 'workspace-global-g1',
  })

  closeActiveTabInWindow(target)

  assert.equal(wasWindowFocused(), true)
  assert.deepEqual(sent, [
    { channel: 'preview:close-tab-request', payload: { id: 'workspace-global-g1' } },
  ])
})

test('closeActiveTabInWindow sends app:close-active-tab when no preview view has focus', () => {
  const { target, sent, wasWindowFocused } = fakeAppWindow({})

  closeActiveTabInWindow(target)

  assert.equal(wasWindowFocused(), false)
  assert.deepEqual(sent, [{ channel: 'app:close-active-tab', payload: undefined }])
})

test('tabToClose and newTabGroup ignore events addressed to another browser dock', () => {
  const mainPanel = {
    id: 'p1',
    group: { id: 'main-group' },
  } as unknown as IDockviewPanel
  const dock = {
    activePanel: mainPanel,
    activeGroup: { id: 'main-group' },
    getPanel: (id: string) => (id === 'p1' ? mainPanel : undefined),
  } as unknown as DockviewApi

  const globalEvent = new CustomEvent('workspace-close-active-website-tab', {
    detail: { previewId: `${GLOBAL_BROWSER_PREVIEW_PREFIX}g1` },
  })
  assert.equal(isGlobalPreviewId(`${GLOBAL_BROWSER_PREVIEW_PREFIX}g1`), true)
  assert.equal(
    isEventForOtherBrowser({ event: globalEvent, previewPrefix: 'workspace-main-' }),
    true,
  )
  assert.equal(
    tabToClose({ dock, event: globalEvent, previewPrefix: 'workspace-main-' }).panel,
    undefined,
  )
  assert.equal(
    newTabGroup({ dock, event: globalEvent, previewPrefix: 'workspace-main-' }).groupId,
    undefined,
  )

  const mainEvent = new CustomEvent('workspace-close-active-website-tab', {
    detail: { previewId: 'workspace-main-p1' },
  })
  assert.equal(
    tabToClose({ dock, event: mainEvent, previewPrefix: 'workspace-main-' }).panel,
    mainPanel,
  )
  assert.equal(
    newTabGroup({ dock, event: mainEvent, previewPrefix: 'workspace-main-' }).groupId,
    'main-group',
  )
})
