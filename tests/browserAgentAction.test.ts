import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  BrowserControlView,
  BrowserControlWindow,
} from '../desktop/browserControl/browserControlTypes'
import { createAgentTabScope } from '../desktop/browserControl/createAgentTabScope/createAgentTabScope'
import type { TabDebugger } from '../desktop/browserControl/createTabDebugger/createTabDebugger'
import { executeBrowserAction } from '../desktop/browserControl/executeBrowserAction/executeBrowserAction'

function fakeView(): BrowserControlView {
  return {
    getBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    getVisible: () => true,
    webContents: {
      isDestroyed: () => false,
      getURL: () => 'http://127.0.0.1:3000/',
      getTitle: () => 'Tab',
      navigationHistory: {
        canGoBack: () => false,
        canGoForward: () => false,
        goBack: () => undefined,
        goForward: () => undefined,
      },
    },
  } as unknown as BrowserControlView
}

const fakeDebugger = {
  userActivity: () => 0,
  lastUserActivity: () => undefined,
  beginAgentAction: () => undefined,
  endAgentAction: () => undefined,
  dialog: () => undefined,
} as unknown as TabDebugger

test('the Browser panel hears which tab an agent acts on, and not what it only looks at', async () => {
  const marked: string[] = []
  const views = new Map<string, BrowserControlView>([['user', fakeView()]])
  const target: BrowserControlWindow = {
    views,
    isDestroyed: () => false,
    openTab: async () => {
      views.set('agent-tab', fakeView())
      return { tabId: 'agent-tab' }
    },
    onAgentAction: (props) => marked.push(props.tabId),
  }
  const { scope } = createAgentTabScope()
  const run = (payload: Record<string, unknown>) =>
    executeBrowserAction({
      target,
      scope,
      agentId: 'conversation:a',
      payload,
      debuggerFor: () => fakeDebugger,
    })

  await run({ action: 'list_tabs' })
  assert.deepEqual(marked, [])
  await run({ action: 'back', tabId: 'user' })
  assert.deepEqual(marked, ['user'])
  await run({ action: 'open_tab', url: 'http://127.0.0.1:3000/a' })
  assert.deepEqual(marked, ['user', 'agent-tab'])
})
