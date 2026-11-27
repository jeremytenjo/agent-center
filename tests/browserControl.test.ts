import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

import {
  createBrowserControlServer,
  type BrowserControlInputEvent,
  type BrowserControlView,
} from '../desktop/browserControl/createBrowserControlServer/createBrowserControlServer'
import { createBrowserPanelServer } from '../src/mcp/createBrowserServer/createBrowserServer'
import {
  codexBrowserMcpArgs,
  dshBrowserMcpPatchLines,
  resolveBrowserMcpSpec,
  writeClaudeBrowserMcpConfig,
} from '../src/server/agents/browserMcpConfig/browserMcpConfig'
import { claudeTurnArgs } from '../src/server/agents/claudeStream/claudeStream'

function createMockView(props: {
  url: string
  title: string
  visible?: boolean
  bounds?: { x: number; y: number; width: number; height: number }
}): {
  view: BrowserControlView
  events: BrowserControlInputEvent[]
  insertedText: string[]
  executedScripts: string[]
} {
  let currentUrl = props.url
  const events: BrowserControlInputEvent[] = []
  const insertedText: string[] = []
  const executedScripts: string[] = []
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const bounds = props.bounds ?? { x: 0, y: 0, width: 1200, height: 800 }

  const emit = (event: string): void => {
    listeners.get(event)?.forEach((listener) => listener())
    listeners.delete(event)
  }

  const view: BrowserControlView = {
    getBounds: () => bounds,
    getVisible: () => props.visible !== false,
    webContents: {
      getURL: () => currentUrl,
      getTitle: () => props.title,
      isDestroyed: () => false,
      loadURL: async (nextUrl: string) => {
        currentUrl = nextUrl
        queueMicrotask(() => emit('did-finish-load'))
      },
      reload: () => {
        queueMicrotask(() => emit('did-finish-load'))
      },
      capturePage: async () => ({
        toPNG: () => Buffer.from('fake-png-bytes'),
        getSize: () => ({ width: bounds.width, height: bounds.height }),
      }),
      executeJavaScript: async (code: string) => {
        executedScripts.push(code)
        if (code.includes('getBoundingClientRect') && code.includes('scrollIntoView')) {
          return { found: true, x: 320, y: 240 }
        }
        if (code.includes('el.focus()')) {
          return true
        }
        return { evaluated: true }
      },
      sendInputEvent: (event: BrowserControlInputEvent) => {
        events.push(event)
      },
      insertText: async (text: string) => {
        insertedText.push(text)
      },
      navigationHistory: {
        canGoBack: () => true,
        canGoForward: () => false,
        goBack: () => {
          queueMicrotask(() => emit('did-finish-load'))
        },
        goForward: () => undefined,
      },
      once: (event: string, listener: (...args: unknown[]) => void) => {
        const set = listeners.get(event) ?? new Set()
        set.add(listener)
        listeners.set(event, set)
      },
      off: (event: string, listener: (...args: unknown[]) => void) => {
        listeners.get(event)?.delete(listener)
      },
    },
  }

  return { view, events, insertedText, executedScripts }
}

test('createBrowserControlServer authenticates requests and drives the active Browser panel view', async (t) => {
  const token = 'test-browser-token'
  const hidden = createMockView({
    url: 'http://127.0.0.1:3000/hidden',
    title: 'Hidden Tab',
    visible: false,
  })
  const active = createMockView({
    url: 'http://127.0.0.1:8081/',
    title: 'Mailboxi',
    visible: true,
  })
  const views = new Map<string, BrowserControlView>([
    ['tab-hidden', hidden.view],
    ['tab-active', active.view],
  ])

  const bridge = createBrowserControlServer({
    resolveWindow: (props) =>
      props.token === token ? { views, isDestroyed: () => false } : undefined,
  })
  const { url } = await bridge.start()
  t.after(async () => {
    await bridge.close()
  })

  const missingAuth = await fetch(`${url}/tabs`)
  assert.equal(missingAuth.status, 401)

  const wrongAuth = await fetch(`${url}/tabs`, {
    headers: { authorization: 'Bearer wrong-token' },
  })
  assert.equal(wrongAuth.status, 403)

  const invalidProtocol = await fetch(`${url}/action`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ action: 'navigate', url: 'file:///etc/passwd' }),
  })
  assert.equal(invalidProtocol.status, 400)

  const { server } = createBrowserPanelServer({ bridgeUrl: url, bridgeToken: token })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'test-client', version: '0.1.0' })
  await client.connect(clientTransport)
  t.after(async () => {
    await client.close()
    await server.close()
  })

  const listed = await client.callTool({ name: 'browser_list_tabs', arguments: {} })
  const listedText = (listed.content as { type: string; text?: string }[])[0]?.text ?? ''
  const parsedTabs = JSON.parse(listedText) as { tabs: { id: string; visible: boolean }[] }
  assert.equal(parsedTabs.tabs.length, 2)
  assert.equal(parsedTabs.tabs[1]?.id, 'tab-active')

  const navigated = await client.callTool({
    name: 'browser_navigate',
    arguments: { url: 'http://127.0.0.1:8081/pricing' },
  })
  const navPayload = JSON.parse(
    (navigated.content as { type: string; text?: string }[])[0]?.text ?? '{}',
  ) as { tabId: string; url: string }
  assert.equal(navPayload.tabId, 'tab-active')
  assert.equal(navPayload.url, 'http://127.0.0.1:8081/pricing')

  const shot = await client.callTool({ name: 'browser_screenshot', arguments: {} })
  const shotContent = shot.content as {
    type: string
    text?: string
    data?: string
    mimeType?: string
  }[]
  assert.equal(shotContent.length, 2)
  assert.equal(shotContent[1]?.type, 'image')
  assert.equal(shotContent[1]?.mimeType, 'image/png')
  assert.equal(
    Buffer.from(shotContent[1]?.data ?? '', 'base64').toString('utf8'),
    'fake-png-bytes',
  )

  await client.callTool({
    name: 'browser_click',
    arguments: { selector: 'button.get-started' },
  })
  assert.deepEqual(
    active.events.map((event) => event.type),
    ['mouseMove', 'mouseDown', 'mouseUp'],
  )

  await client.callTool({
    name: 'browser_type',
    arguments: { selector: 'input[name="email"]', text: 'ada@example.com', submit: true },
  })
  assert.deepEqual(active.insertedText, ['ada@example.com'])
  assert.equal(active.events.at(-1)?.type, 'keyUp')
})

test('browserMcpConfig generates Claude and Codex MCP arguments when bridge env is set', async (t) => {
  assert.equal(resolveBrowserMcpSpec({ env: {} }).spec, null)
  assert.deepEqual(codexBrowserMcpArgs({ env: {} }).args, [])

  const env = {
    AGENT_CENTER_BROWSER_CONTROL_URL: 'http://127.0.0.1:41234',
    AGENT_CENTER_BROWSER_CONTROL_TOKEN: 'secret-token',
  }
  const { spec } = resolveBrowserMcpSpec({
    env,
    home: process.cwd(),
    execPath: '/usr/local/bin/node',
  })
  assert.ok(spec)
  assert.equal(spec.name, 'agent-center-browser')
  assert.equal(spec.env.AGENT_CENTER_BROWSER_CONTROL_URL, 'http://127.0.0.1:41234')
  assert.equal(spec.env.AGENT_CENTER_BROWSER_CONTROL_TOKEN, 'secret-token')

  const tempDir = await mkdtemp(join(tmpdir(), 'ac-browser-mcp-test-'))
  t.after(async () => {
    await rm(tempDir, { recursive: true, force: true })
  })
  const { file } = await writeClaudeBrowserMcpConfig({
    directory: tempDir,
    env,
    home: process.cwd(),
    execPath: '/usr/local/bin/node',
  })
  assert.ok(file)
  const parsed = JSON.parse(await readFile(file, 'utf8')) as {
    mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }>
  }
  assert.equal(parsed.mcpServers['agent-center-browser']?.command, '/usr/local/bin/node')

  const turnArgs = claudeTurnArgs({
    model: 'claude-sonnet-4-5',
    effort: 'medium',
    systemPromptFile: '/tmp/prompt.md',
    mcpConfigFile: file,
  })
  assert.ok(turnArgs.includes('--mcp-config'))
  assert.ok(turnArgs.includes(file))

  const codexArgs = codexBrowserMcpArgs({
    env,
    home: process.cwd(),
    execPath: '/usr/local/bin/node',
  }).args
  assert.equal(codexArgs.length, 6)
  assert.ok(codexArgs[1]?.startsWith('mcp_servers.agent_center_browser.command='))

  assert.deepEqual(dshBrowserMcpPatchLines({ env: {} }).lines, [])
  const dshPatch = dshBrowserMcpPatchLines({
    env,
    home: process.cwd(),
    execPath: '/usr/local/bin/node',
  }).lines.join('\n')
  assert.ok(dshPatch.includes('name: "@deepseek-ai/dsh-mcp-client"'))
  assert.ok(dshPatch.includes('transport: "stdio"'))
  assert.ok(dshPatch.includes('serverName: "agent-center-browser"'))
  assert.ok(dshPatch.includes('AGENT_CENTER_BROWSER_CONTROL_URL: "http://127.0.0.1:41234"'))
})
