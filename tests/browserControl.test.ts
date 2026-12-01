import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

import {
  buildAccessibilitySnapshot,
  findSnapshotLines,
  limitSnapshot,
  type AXNode,
} from '../desktop/browserControl/buildAccessibilitySnapshot/buildAccessibilitySnapshot'
import { createAgentTabScope } from '../desktop/browserControl/createAgentTabScope/createAgentTabScope'
import {
  BROWSER_AGENT_HEADER,
  createBrowserControlServer,
  type BrowserControlView,
  type BrowserControlWindow,
} from '../desktop/browserControl/createBrowserControlServer/createBrowserControlServer'
import { resolveKeyDefinition } from '../desktop/browserControl/resolveKeyDefinition/resolveKeyDefinition'
import { createBrowserPanelServer } from '../src/mcp/createBrowserServer/createBrowserServer'
import { BROWSER_TOOLS } from '../src/mcp/tools/browserTools'
import { resolveAgentCapabilities } from '../src/server/agents/agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import { prepareRuntimeCapabilities } from '../src/server/agents/agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import { claudeTurnArgs } from '../src/server/agents/claudeStream/claudeStream'

type Command = { method: string; params: Record<string, unknown> }
type Listener = (...args: never[]) => void

const AX_NODES: AXNode[] = [
  {
    nodeId: '1',
    role: { value: 'RootWebArea' },
    name: { value: 'Shop' },
    childIds: ['2', '3', '6'],
    backendDOMNodeId: 1,
  },
  {
    nodeId: '2',
    parentId: '1',
    role: { value: 'heading' },
    name: { value: 'Welcome' },
    properties: [{ name: 'level', value: { value: 1 } }],
    childIds: ['7'],
    backendDOMNodeId: 10,
  },
  {
    nodeId: '7',
    parentId: '2',
    role: { value: 'StaticText' },
    name: { value: 'Welcome' },
  },
  {
    nodeId: '3',
    parentId: '1',
    role: { value: 'generic' },
    childIds: ['4', '5'],
    backendDOMNodeId: 11,
  },
  {
    nodeId: '4',
    parentId: '3',
    role: { value: 'textbox' },
    name: { value: 'Email' },
    value: { value: 'old@example.com' },
    backendDOMNodeId: 12,
  },
  {
    nodeId: '5',
    parentId: '3',
    role: { value: 'button' },
    name: { value: 'Sign in' },
    properties: [{ name: 'disabled', value: { value: false } }],
    backendDOMNodeId: 13,
  },
  {
    nodeId: '6',
    parentId: '1',
    role: { value: 'checkbox' },
    name: { value: 'Remember me' },
    properties: [{ name: 'checked', value: { value: 'true' } }],
    backendDOMNodeId: 14,
    ignored: false,
  },
]

function createMockView(props: { url: string; title: string; visible?: boolean }): {
  view: BrowserControlView
  commands: Command[]
  emitCdp: (method: string, params: Record<string, unknown>) => void
  emitContents: (event: string, ...args: unknown[]) => void
  throttling: boolean[]
  evalDelayMs: { value: number }
  order: string[]
} {
  let currentUrl = props.url
  let destroyed = false
  let attached = false
  const commands: Command[] = []
  const throttling: boolean[] = []
  const evalDelayMs = { value: 0 }
  const order: string[] = []
  const cdpListeners = new Map<string, Set<Listener>>()
  const contentsListeners = new Map<string, Set<Listener>>()
  const onceListeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const add = (
    map: Map<string, Set<Listener>>,
    event: string,
    listener: Listener,
  ): void => {
    const set = map.get(event) ?? new Set()
    set.add(listener)
    map.set(event, set)
  }
  const emitContents = (event: string, ...args: unknown[]): void => {
    contentsListeners
      .get(event)
      ?.forEach((listener) => (listener as (...a: unknown[]) => void)(...args))
    onceListeners.get(event)?.forEach((listener) => listener(...args))
    onceListeners.delete(event)
  }
  const emitCdp = (method: string, params: Record<string, unknown>): void => {
    cdpListeners
      .get('message')
      ?.forEach((listener) => (listener as (...a: unknown[]) => void)({}, method, params))
  }

  const respond = async (
    method: string,
    params: Record<string, unknown>,
  ): Promise<unknown> => {
    if (method === 'Accessibility.getFullAXTree') return { nodes: AX_NODES }
    if (method === 'DOM.getContentQuads')
      return { quads: [[100, 200, 140, 200, 140, 220, 100, 220]] }
    if (method === 'DOM.resolveNode')
      return { object: { objectId: `node-${String(params.backendNodeId)}` } }
    if (method === 'DOM.describeNode') return { node: { backendNodeId: 13 } }
    if (method === 'Runtime.callFunctionOn') {
      const declaration = String(params.functionDeclaration)
      if (declaration.includes("'checked' in this")) return { result: { value: false } }
      if (declaration.includes('HTMLSelectElement'))
        return { result: { value: ['blue'] } }
      if (declaration.includes('this.select()')) return { result: { value: 'selected' } }
      return { result: { value: true } }
    }
    if (method === 'Runtime.evaluate') {
      const expression = String(params.expression)
      if (expression.startsWith('document.querySelector'))
        return { result: { objectId: 'selected-node', type: 'object' } }
      order.push(`start:${expression}`)
      if (evalDelayMs.value)
        await new Promise((resolve) => setTimeout(resolve, evalDelayMs.value))
      order.push(`end:${expression}`)
      if (expression.includes('innerText')) return { result: { value: true } }
      return { result: { value: { evaluated: expression } } }
    }
    if (method === 'Page.captureScreenshot')
      return { data: Buffer.from('fake-png-bytes').toString('base64') }
    return {}
  }

  const view: BrowserControlView = {
    getBounds: () => ({ x: 0, y: 0, width: 1200, height: 800 }),
    getVisible: () => props.visible !== false,
    webContents: {
      debugger: {
        attach: () => {
          attached = true
        },
        isAttached: () => attached,
        detach: () => {
          attached = false
        },
        sendCommand: async (method: string, params?: Record<string, unknown>) => {
          commands.push({ method, params: params ?? {} })
          return respond(method, params ?? {})
        },
        on: (event: string, listener: Listener) => add(cdpListeners, event, listener),
        off: (event: string, listener: Listener) =>
          cdpListeners.get(event)?.delete(listener),
      },
      setBackgroundThrottling: (allowed: boolean) => {
        throttling.push(allowed)
      },
      getURL: () => currentUrl,
      getTitle: () => props.title,
      isDestroyed: () => destroyed,
      close: () => {
        destroyed = true
      },
      loadURL: async (nextUrl: string) => {
        currentUrl = nextUrl
        queueMicrotask(() => {
          emitContents('did-start-navigation', {
            url: nextUrl,
            isMainFrame: true,
            isSameDocument: false,
          })
          emitContents('did-navigate', {}, nextUrl)
          emitContents('did-finish-load')
        })
      },
      reload: () => queueMicrotask(() => emitContents('did-finish-load')),
      capturePage: async () => ({
        toPNG: () => Buffer.from('fallback-png'),
        getSize: () => ({ width: 1200, height: 800 }),
      }),
      navigationHistory: {
        canGoBack: () => true,
        canGoForward: () => false,
        goBack: () => queueMicrotask(() => emitContents('did-finish-load')),
        goForward: () => undefined,
      },
      on: (event: string, listener: Listener) => add(contentsListeners, event, listener),
      once: (event: string, listener: (...args: unknown[]) => void) => {
        const set = onceListeners.get(event) ?? new Set()
        set.add(listener)
        onceListeners.set(event, set)
      },
      off: (event: string, listener: Listener) => {
        contentsListeners.get(event)?.delete(listener)
        onceListeners.get(event)?.delete(listener as (...args: unknown[]) => void)
      },
    },
  }
  return { view, commands, emitCdp, emitContents, throttling, evalDelayMs, order }
}

async function startBridge(props: { window: BrowserControlWindow; token: string }) {
  const bridge = createBrowserControlServer({
    resolveWindow: (args) => (args.token === props.token ? props.window : undefined),
  })
  const { url } = await bridge.start()
  const call = async (args: {
    action: string
    agent?: string
    params?: Record<string, unknown>
  }) => {
    const response = await fetch(`${url}/action`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${props.token}`,
        'content-type': 'application/json',
        ...(args.agent ? { [BROWSER_AGENT_HEADER]: args.agent } : {}),
      },
      body: JSON.stringify({ action: args.action, ...(args.params ?? {}) }),
    })
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    }
  }
  return { bridge, url, call }
}

async function connectTools(props: { url: string; token: string; agentId?: string }) {
  const { server } = createBrowserPanelServer({
    bridgeUrl: props.url,
    bridgeToken: props.token,
    ...(props.agentId ? { agentId: props.agentId } : {}),
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'test-client', version: '0.1.0' })
  await client.connect(clientTransport)
  const text = async (
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<string> => {
    const result = await client.callTool({ name, arguments: args })
    return (result.content as { type: string; text?: string }[])[0]?.text ?? ''
  }
  return { client, server, text }
}

test('buildAccessibilitySnapshot outlines the page with refs and flattens wrappers', () => {
  const { lines } = buildAccessibilitySnapshot({ nodes: AX_NODES })
  assert.deepEqual(lines, [
    '- heading "Welcome" [level=1] [ref=e10]',
    '- textbox "Email" [ref=e12]: "old@example.com"',
    '- button "Sign in" [ref=e13]',
    '- checkbox "Remember me" [checked] [ref=e14]',
  ])
  const limited = limitSnapshot({ lines, maxChars: 60 })
  assert.equal(limited.truncated, true)
  assert.match(limited.text, /browser_find/)
  const found = findSnapshotLines({ lines, query: 'sign', limit: 10 })
  assert.deepEqual(found.matches, ['- button "Sign in" [ref=e13]'])
})

test('resolveKeyDefinition reads named keys, characters, and combinations', () => {
  assert.deepEqual(resolveKeyDefinition({ key: 'Return' }).definition, {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    text: '\r',
    modifiers: 0,
    commands: [],
  })
  const shiftTab = resolveKeyDefinition({ key: 'Shift+Tab' }).definition
  assert.equal(shiftTab.modifiers, 8)
  assert.equal(shiftTab.text, undefined)
  const selectAll = resolveKeyDefinition({ key: 'a', modifiers: ['meta'] }).definition
  assert.equal(selectAll.modifiers, 4)
  assert.deepEqual(selectAll.commands, ['selectAll'])
  assert.equal(selectAll.text, undefined)
  assert.throws(() => resolveKeyDefinition({ key: 'Hyper+a' }), /Unknown modifier/)
})

test("createAgentTabScope keeps agents out of each other's tabs", () => {
  const { scope } = createAgentTabScope()
  const tabs = [
    { id: 'user', visible: true },
    { id: 'a-tab', visible: false },
  ]
  scope.claim({ agentId: 'a', tabId: 'a-tab' })
  assert.equal(scope.access({ agentId: 'a', tabId: 'a-tab' }), 'own')
  assert.equal(scope.access({ agentId: 'b', tabId: 'a-tab' }), 'other-agent')
  assert.equal(scope.access({ agentId: 'b', tabId: 'user' }), 'shared')
  assert.equal(scope.pick({ agentId: 'a', tabs }).tabId, 'a-tab')
  assert.equal(scope.pick({ agentId: 'b', tabs }).tabId, 'user')
  scope.see({ agentId: 'b', tabId: 'user', activity: 0 })
  assert.equal(
    scope.changedSinceSeen({ agentId: 'b', tabId: 'user', activity: 0 }),
    false,
  )
  assert.equal(scope.changedSinceSeen({ agentId: 'b', tabId: 'user', activity: 1 }), true)
  assert.equal(
    scope.changedSinceSeen({ agentId: 'a', tabId: 'user', activity: 1 }),
    false,
  )
  scope.prune({ openTabIds: ['user'] })
  assert.equal(scope.access({ agentId: 'b', tabId: 'a-tab' }), 'shared')
})

test('the browser bridge authenticates, attaches CDP, and drives elements by snapshot ref', async (t) => {
  const token = 'test-browser-token'
  const active = createMockView({ url: 'http://127.0.0.1:8081/', title: 'Shop' })
  const views = new Map<string, BrowserControlView>([['tab-active', active.view]])
  const { bridge, url } = await startBridge({
    token,
    window: { views, isDestroyed: () => false },
  })
  t.after(() => bridge.close())

  assert.equal((await fetch(`${url}/tabs`)).status, 401)
  assert.equal(
    (await fetch(`${url}/tabs`, { headers: { authorization: 'Bearer wrong-token' } }))
      .status,
    403,
  )
  const invalid = await fetch(`${url}/action`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'navigate', url: 'file:///etc/passwd' }),
  })
  assert.equal(invalid.status, 400)

  const { client, server, text } = await connectTools({ url, token })
  t.after(async () => {
    await client.close()
    await server.close()
  })

  const listed = await client.listTools()
  assert.deepEqual(
    listed.tools.map((tool) => tool.name),
    BROWSER_TOOLS.map((tool) => tool.name),
  )

  const snapshot = await text('browser_snapshot')
  assert.match(
    snapshot,
    /^Tab: tab-active\nURL: http:\/\/127\.0\.0\.1:8081\/\nTitle: Shop/,
  )
  assert.match(snapshot, /- button "Sign in" \[ref=e13\]/)
  // Attaching keeps a hidden tab rendering for the agent.
  assert.ok(
    active.commands.some((item) => item.method === 'Emulation.setFocusEmulationEnabled'),
  )
  assert.deepEqual(active.throttling, [false])

  await text('browser_click', { ref: 'e13' })
  const mouse = active.commands.filter(
    (item) => item.method === 'Input.dispatchMouseEvent',
  )
  assert.deepEqual(
    mouse.map((item) => item.params.type),
    ['mouseMoved', 'mousePressed', 'mouseReleased'],
  )
  assert.equal(mouse[1]?.params.x, 120)
  assert.equal(mouse[1]?.params.y, 210)
  assert.ok(
    active.commands.some(
      (item) => item.method === 'DOM.getContentQuads' && item.params.backendNodeId === 13,
    ),
  )

  await text('browser_type', {
    ref: 'e12',
    text: 'ada@example.com',
    clear: true,
    submit: true,
  })
  assert.deepEqual(
    active.commands
      .filter((item) => item.method === 'Input.insertText')
      .map((item) => item.params.text),
    ['ada@example.com'],
  )
  const keys = active.commands.filter((item) => item.method === 'Input.dispatchKeyEvent')
  assert.deepEqual(
    keys.map((item) => [item.params.type, item.params.key]),
    [
      ['keyDown', 'Enter'],
      ['keyUp', 'Enter'],
    ],
  )

  const filled = JSON.parse(
    await text('browser_fill_form', {
      fields: [
        { ref: 'e14', type: 'checkbox', value: true },
        { ref: 'e15', type: 'combobox', value: 'blue' },
      ],
    }),
  ) as { filled: { ref: string }[] }
  assert.deepEqual(
    filled.filled.map((item) => item.ref),
    ['e14', 'e15'],
  )

  const shot = await client.callTool({ name: 'browser_screenshot', arguments: {} })
  const shotContent = shot.content as { type: string; data?: string; mimeType?: string }[]
  assert.equal(shotContent[1]?.type, 'image')
  assert.equal(
    Buffer.from(shotContent[1]?.data ?? '', 'base64').toString('utf8'),
    'fake-png-bytes',
  )

  const found = JSON.parse(await text('browser_find', { query: 'email' })) as {
    matches: string[]
  }
  assert.deepEqual(found.matches, ['- textbox "Email" [ref=e12]: "old@example.com"'])
})

test('the browser bridge records console, network, and dialogs', async (t) => {
  const token = 'test-browser-token'
  const tab = createMockView({ url: 'http://127.0.0.1:3000/', title: 'App' })
  const views = new Map<string, BrowserControlView>([['tab', tab.view]])
  const { bridge, call } = await startBridge({
    token,
    window: { views, isDestroyed: () => false },
  })
  t.after(() => bridge.close())

  await call({ action: 'snapshot' })
  tab.emitCdp('Runtime.consoleAPICalled', {
    type: 'log',
    args: [
      { type: 'string', value: 'hello' },
      { type: 'number', value: 2 },
    ],
  })
  tab.emitCdp('Runtime.exceptionThrown', {
    exceptionDetails: {
      text: 'Uncaught',
      exception: { description: 'TypeError: x is undefined' },
    },
  })
  tab.emitCdp('Network.requestWillBeSent', {
    requestId: '1',
    type: 'Fetch',
    request: { method: 'POST', url: 'http://127.0.0.1:3000/api/save' },
  })
  tab.emitCdp('Network.responseReceived', { requestId: '1', response: { status: 500 } })
  tab.emitCdp('Network.requestWillBeSent', {
    requestId: '2',
    request: { method: 'GET', url: 'http://127.0.0.1:3000/ok.js' },
  })
  tab.emitCdp('Network.responseReceived', { requestId: '2', response: { status: 200 } })

  const consoleResult = await call({
    action: 'console_messages',
    params: { onlyErrors: true },
  })
  assert.deepEqual(
    (consoleResult.body.messages as { text: string }[]).map((item) => item.text),
    ['TypeError: x is undefined'],
  )
  const allConsole = await call({ action: 'console_messages' })
  assert.equal((allConsole.body.messages as { text: string }[])[0]?.text, 'hello 2')

  const failed = await call({ action: 'network_requests', params: { onlyFailed: true } })
  assert.deepEqual(failed.body.requests, [
    {
      method: 'POST',
      url: 'http://127.0.0.1:3000/api/save',
      resourceType: 'Fetch',
      status: 500,
    },
  ])

  tab.emitCdp('Page.javascriptDialogOpening', { type: 'confirm', message: 'Delete it?' })
  const withDialog = await call({ action: 'list_tabs' })
  assert.equal(withDialog.status, 200)
  const looked = await call({ action: 'snapshot' })
  assert.deepEqual(looked.body.dialog, { type: 'confirm', message: 'Delete it?' })
  const handled = await call({ action: 'handle_dialog', params: { accept: false } })
  assert.equal(handled.status, 200)
  assert.ok(
    tab.commands.some(
      (item) =>
        item.method === 'Page.handleJavaScriptDialog' && item.params.accept === false,
    ),
  )
})

test('the browser bridge scopes tabs per agent and skips acting after the user changed a tab', async (t) => {
  const token = 'test-browser-token'
  const userTab = createMockView({ url: 'http://127.0.0.1:3000/', title: 'User tab' })
  const views = new Map<string, BrowserControlView>([['user', userTab.view]])
  const opened: string[] = []
  const window: BrowserControlWindow = {
    views,
    isDestroyed: () => false,
    openTab: async (args) => {
      const tabId = `agent-tab-${opened.length + 1}`
      opened.push(args.url)
      views.set(
        tabId,
        createMockView({ url: args.url, title: 'Agent tab', visible: false }).view,
      )
      return { tabId }
    },
  }
  const { bridge, call } = await startBridge({ token, window })
  t.after(() => bridge.close())

  const openedTab = await call({
    action: 'open_tab',
    agent: 'feature:a:agent:1',
    params: { url: 'http://127.0.0.1:3000/a' },
  })
  assert.equal(openedTab.body.tabId, 'agent-tab-1')
  assert.deepEqual(opened, ['http://127.0.0.1:3000/a'])
  const refused = await call({
    action: 'open_tab',
    agent: 'feature:a:agent:1',
    params: { url: 'javascript:alert(1)' },
  })
  assert.equal(refused.status, 400)

  const listedByA = await call({ action: 'list_tabs', agent: 'feature:a:agent:1' })
  const tabsA = listedByA.body.tabs as { id: string; access: string; current: boolean }[]
  assert.deepEqual(
    tabsA.map((tab) => [tab.id, tab.access, tab.current]),
    [
      ['user', 'shared', false],
      ['agent-tab-1', 'own', true],
    ],
  )
  const listedByB = await call({ action: 'list_tabs', agent: 'conversation:b' })
  assert.deepEqual(
    (listedByB.body.tabs as { id: string }[]).map((tab) => tab.id),
    ['user'],
  )
  assert.equal(listedByB.body.otherAgentTabs, 1)

  const intrusion = await call({
    action: 'click',
    agent: 'conversation:b',
    params: { tabId: 'agent-tab-1', ref: 'e13' },
  })
  assert.equal(intrusion.status, 400)
  assert.match(String(intrusion.body.error), /belongs to another agent/)
  const closeShared = await call({ action: 'close_tab', agent: 'conversation:b' })
  assert.match(String(closeShared.body.error), /only tabs you opened/)

  // Agent B looks at the user's tab, then the user clicks in it.
  await call({ action: 'snapshot', agent: 'conversation:b' })
  userTab.emitContents('input-event', {}, { type: 'mouseDown' })
  const skipped = await call({
    action: 'click',
    agent: 'conversation:b',
    params: { ref: 'e13' },
  })
  assert.equal(skipped.body.skipped, true)
  assert.match(String(skipped.body.reason), /user clicked/)
  assert.equal(
    userTab.commands.filter((item) => item.method === 'Input.dispatchMouseEvent').length,
    0,
  )
  const retried = await call({
    action: 'click',
    agent: 'conversation:b',
    params: { ref: 'e13' },
  })
  assert.equal(retried.body.skipped, undefined)
  assert.equal(
    userTab.commands.filter((item) => item.method === 'Input.dispatchMouseEvent').length,
    3,
  )

  // The agent's own navigation is not mistaken for the user's.
  await call({
    action: 'navigate',
    agent: 'conversation:b',
    params: { url: 'http://127.0.0.1:3000/next' },
  })
  const afterNavigate = await call({
    action: 'click',
    agent: 'conversation:b',
    params: { ref: 'e13' },
  })
  assert.equal(afterNavigate.body.skipped, undefined)

  const closed = await call({ action: 'close_tab', agent: 'feature:a:agent:1' })
  assert.equal(closed.body.closed, true)
  const afterClose = await call({ action: 'list_tabs', agent: 'feature:a:agent:1' })
  assert.deepEqual(
    (afterClose.body.tabs as { id: string }[]).map((tab) => tab.id),
    ['user'],
  )
})

test('the browser bridge runs calls one at a time', async (t) => {
  const token = 'test-browser-token'
  const tab = createMockView({ url: 'http://127.0.0.1:3000/', title: 'App' })
  tab.evalDelayMs.value = 40
  const views = new Map<string, BrowserControlView>([['tab', tab.view]])
  const { bridge, call } = await startBridge({
    token,
    window: { views, isDestroyed: () => false },
  })
  t.after(() => bridge.close())

  const results = await Promise.all([
    call({ action: 'eval', agent: 'a', params: { expression: 'first' } }),
    call({ action: 'eval', agent: 'b', params: { expression: 'second' } }),
  ])
  assert.deepEqual(
    results.map((item) => item.status),
    [200, 200],
  )
  assert.deepEqual(tab.order, ['start:first', 'end:first', 'start:second', 'end:second'])
})

test('resolveAgentCapabilities and runtime adapters wire Browser MCP when bridge env is set', async (t) => {
  assert.deepEqual(resolveAgentCapabilities({ env: {} }).capabilities.mcpServers, [])

  const env = {
    AGENT_CENTER_BROWSER_CONTROL_URL: 'http://127.0.0.1:41234',
    AGENT_CENTER_BROWSER_CONTROL_TOKEN: 'secret-token',
  }
  const { capabilities } = resolveAgentCapabilities({
    env,
    home: process.cwd(),
    execPath: '/usr/local/bin/node',
    browserAgentId: 'feature:checkout:agent:7',
  })
  assert.equal(capabilities.mcpServers.length, 1)
  assert.equal(capabilities.mcpServers[0]?.name, 'agent-center-browser')
  assert.equal(
    capabilities.mcpServers[0]?.env.AGENT_CENTER_BROWSER_AGENT_ID,
    'feature:checkout:agent:7',
  )
  assert.equal(capabilities.promptAddenda.length, 1)
  assert.match(capabilities.promptAddenda[0] ?? '', /browser_tabs/)

  const tempDir = await mkdtemp(join(tmpdir(), 'ac-browser-mcp-test-'))
  t.after(async () => {
    await rm(tempDir, { recursive: true, force: true })
  })

  const claude = await prepareRuntimeCapabilities({
    runtime: 'claude',
    capabilities,
    tempDirectory: tempDir,
  })
  assert.ok(claude.launch.mcpConfigFile)
  const parsed = JSON.parse(await readFile(claude.launch.mcpConfigFile, 'utf8')) as {
    mcpServers: Record<
      string,
      { command: string; args: string[]; env: Record<string, string> }
    >
  }
  assert.equal(parsed.mcpServers['agent-center-browser']?.command, '/usr/local/bin/node')

  const turnArgs = claudeTurnArgs({
    model: 'claude-sonnet-4-5',
    effort: 'medium',
    systemPromptFile: '/tmp/prompt.md',
    mcpConfigFile: claude.launch.mcpConfigFile,
  })
  assert.ok(turnArgs.includes('--mcp-config'))
  assert.ok(turnArgs.includes(claude.launch.mcpConfigFile))

  const codex = await prepareRuntimeCapabilities({ runtime: 'codex', capabilities })
  assert.equal(codex.launch.cliArgs.length, 6)
  assert.ok(
    codex.launch.cliArgs[1]?.startsWith('mcp_servers.agent_center_browser.command='),
  )
  assert.match(
    codex.launch.cliArgs[5] ?? '',
    /AGENT_CENTER_BROWSER_AGENT_ID = "feature:checkout:agent:7"/,
  )

  const dsh = await prepareRuntimeCapabilities({ runtime: 'dsh', capabilities })
  const dshPatch = dsh.launch.dshPatchLines.join('\n')
  assert.ok(dshPatch.includes('name: "@deepseek-ai/dsh-mcp-client"'))
  assert.ok(dshPatch.includes('transport: "stdio"'))
  assert.ok(dshPatch.includes('serverName: "agent-center-browser"'))
  assert.ok(
    dshPatch.includes('AGENT_CENTER_BROWSER_CONTROL_URL: "http://127.0.0.1:41234"'),
  )

  const scoped = await prepareRuntimeCapabilities({
    runtime: 'dsh',
    env,
    home: process.cwd(),
    execPath: '/usr/local/bin/node',
    browserAgentId: 'conversation:abc',
  })
  assert.ok(
    scoped.launch.dshPatchLines
      .join('\n')
      .includes('AGENT_CENTER_BROWSER_AGENT_ID: "conversation:abc"'),
  )
})

test('open_tab answers once the new tab has loaded its page', async (t) => {
  const token = 'test-browser-token'
  const views = new Map<string, BrowserControlView>()
  const agentTab = createMockView({ url: 'http://127.0.0.1:3000/', title: 'Agent tab' })
  let loading = true
  agentTab.view.webContents.isLoading = () => loading
  const window: BrowserControlWindow = {
    views,
    isDestroyed: () => false,
    openTab: async () => {
      views.set('agent-tab', agentTab.view)
      return { tabId: 'agent-tab' }
    },
  }
  const { bridge, call } = await startBridge({ token, window })
  t.after(() => bridge.close())

  let answered = false
  const opened = call({
    action: 'open_tab',
    agent: 'conversation:a',
    params: { url: 'http://127.0.0.1:3000/' },
  }).then((response) => {
    answered = true
    return response
  })
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(answered, false)
  loading = false
  agentTab.emitContents('did-finish-load')
  assert.equal((await opened).body.tabId, 'agent-tab')
})
