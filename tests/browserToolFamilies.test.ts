import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

import { registerBrowserTools } from '../src/mcp/tools/browserTools'

test('browser tool families route each action to its own control-server action', async (t) => {
  const received: Record<string, unknown>[] = []
  const bridge = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk: Buffer) => {
      body += String(chunk)
    })
    request.on('end', () => {
      received.push(JSON.parse(body) as Record<string, unknown>)
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end('{"ok":true}')
    })
  })
  await new Promise<void>((resolve) => bridge.listen(0, '127.0.0.1', resolve))
  t.after(() => bridge.close())

  const server = new McpServer({ name: 'test', version: '0.0.0' })
  registerBrowserTools({
    server,
    bridgeUrl: `http://127.0.0.1:${(bridge.address() as AddressInfo).port}`,
    bridgeToken: 'token',
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0.0.0' })
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  t.after(async () => {
    await client.close()
    await server.close()
  })

  const calls: [string, Record<string, unknown>][] = [
    ['browser_tabs', {}],
    ['browser_tabs', { action: 'open', url: 'http://localhost:3000/' }],
    ['browser_tabs', { action: 'focus', tabId: 't1' }],
    ['browser_tabs', { action: 'close', tabId: 't1' }],
    ['browser_navigate', { url: 'http://localhost:3000/a' }],
    ['browser_navigate', { action: 'back' }],
    ['browser_navigate', { action: 'reload', tabId: 't1' }],
    ['browser_mouse', { deltaY: 200 }],
    ['browser_mouse', { action: 'drag', startX: 1, startY: 2, endX: 3, endY: 4 }],
    ['browser_logs', { action: 'network', onlyFailed: true }],
    ['browser_click', { ref: 'e1' }],
  ]
  await calls.reduce(
    (previous, [name, args]) =>
      previous.then(async () => {
        const result = await client.callTool({ name, arguments: args })
        assert.equal(result.isError, undefined, `${name} failed`)
      }),
    Promise.resolve(),
  )
  assert.deepEqual(received, [
    { action: 'list_tabs' },
    { action: 'open_tab', url: 'http://localhost:3000/' },
    { action: 'focus_tab', tabId: 't1' },
    { action: 'close_tab', tabId: 't1' },
    { action: 'navigate', url: 'http://localhost:3000/a' },
    { action: 'back' },
    { action: 'reload', tabId: 't1' },
    { action: 'mouse_wheel', deltaY: 200 },
    { action: 'mouse_drag_xy', startX: 1, startY: 2, endX: 3, endY: 4 },
    { action: 'network_requests', onlyFailed: true },
    { action: 'click', ref: 'e1' },
  ])
})
