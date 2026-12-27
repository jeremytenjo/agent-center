import assert from 'node:assert/strict'
import test from 'node:test'

import {
  openGlobalBrowser,
  openWorkspaceBrowser,
  pendingWorkspaceBrowserUrlKey,
} from '../src/modules/workspace/lib/workspaceBrowser/workspaceBrowser'

type StubWindow = EventTarget & {
  location: { hash: string }
  sessionStorage: Storage
  agentCenterDesktop?: unknown
}

function stubWindow(props: {
  onOpen?: (event: Event) => void
  desktop?: boolean
  hash?: string
}): { window: StubWindow; restore: () => void } {
  const target = new EventTarget() as StubWindow
  if (props.onOpen) target.addEventListener('workspace-open-browser-url', props.onOpen)
  const values = new Map<string, string>()
  target.location = { hash: props.hash ?? '#/agent-center' }
  target.sessionStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } as unknown as Storage
  target.agentCenterDesktop = props.desktop ? {} : undefined
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: target,
  })
  return {
    window: target,
    restore: () => {
      if (previous) Object.defineProperty(globalThis, 'window', previous)
      else Reflect.deleteProperty(globalThis, 'window')
    },
  }
}

test('reports a URL the workspace browser accepted', () => {
  let opened = ''
  const stub = stubWindow({
    onOpen: (event) => {
      opened = (event as CustomEvent<{ url: string }>).detail.url
      event.preventDefault()
    },
  })
  try {
    const result = openWorkspaceBrowser({
      url: 'https://github.com/acme/widgets/tree/main',
    })
    assert.equal(result.handled, true)
    assert.equal(opened, 'https://github.com/acme/widgets/tree/main')
    assert.equal(stub.window.location.hash, '#/agent-center')
  } finally {
    stub.restore()
  }
})

test('reports an unhandled URL so the browser can open instead', () => {
  const stub = stubWindow({})
  try {
    assert.equal(
      openWorkspaceBrowser({ url: 'https://github.com/acme/widgets' }).handled,
      false,
    )
  } finally {
    stub.restore()
  }
})

test('hands the URL to the workspace route when the browser is not mounted', () => {
  const stub = stubWindow({ desktop: true, hash: '#/agent-center' })
  try {
    const result = openWorkspaceBrowser({ url: 'https://github.com/acme/widgets' })
    assert.equal(result.handled, true)
    assert.equal(stub.window.location.hash, '#/workspace')
    assert.equal(
      stub.window.sessionStorage.getItem(pendingWorkspaceBrowserUrlKey),
      'https://github.com/acme/widgets',
    )
  } finally {
    stub.restore()
  }
})

test('does not navigate when the workspace route is already open', () => {
  const stub = stubWindow({ desktop: true, hash: '#/workspace' })
  try {
    assert.equal(
      openWorkspaceBrowser({ url: 'https://github.com/acme/widgets' }).handled,
      false,
    )
    assert.equal(stub.window.sessionStorage.getItem(pendingWorkspaceBrowserUrlKey), null)
  } finally {
    stub.restore()
  }
})

test('openGlobalBrowser navigates to #/browser and queues the URL in the desktop app', () => {
  const stub = stubWindow({ desktop: true, hash: '#/email' })
  try {
    const result = openGlobalBrowser({ url: 'https://www.socialseed.com/reports/123' })
    assert.equal(result.handled, true)
    assert.equal(stub.window.location.hash, '#/browser')
    assert.equal(
      stub.window.sessionStorage.getItem(pendingWorkspaceBrowserUrlKey),
      'https://www.socialseed.com/reports/123',
    )
  } finally {
    stub.restore()
  }
})

test('openGlobalBrowser ignores mailto links and non-desktop environments', () => {
  const desktopStub = stubWindow({ desktop: true, hash: '#/email' })
  try {
    assert.equal(openGlobalBrowser({ url: 'mailto:hello@example.com' }).handled, false)
    assert.equal(desktopStub.window.location.hash, '#/email')
  } finally {
    desktopStub.restore()
  }

  const webStub = stubWindow({ desktop: false, hash: '#/email' })
  try {
    assert.equal(openGlobalBrowser({ url: 'https://example.com' }).handled, false)
    assert.equal(webStub.window.location.hash, '#/email')
  } finally {
    webStub.restore()
  }
})

test('leaves Chat View so the opened browser tab is visible', () => {
  const stub = stubWindow({ onOpen: (event) => event.preventDefault() })
  const saved: boolean[] = []
  stub.window.agentCenterDesktop = {
    savedChatView: () => true,
    saveChatView: async (enabled: boolean) => void saved.push(enabled),
  }
  try {
    const result = openWorkspaceBrowser({ url: 'https://sonniss.com/gameaudiogdc' })
    assert.equal(result.handled, true)
    assert.deepEqual(saved, [false])
  } finally {
    stub.restore()
  }
})
