import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

type ToolResult = { tool: string; isError: boolean; text: string }
type Conversation = {
  conversation: { messages: { role: string; text: string }[] }
  busy: boolean
  runtimeError: string | null
}

const PAGE = `<!doctype html><html><head><title>E2E page</title></head><body>
<h1>E2E page</h1>
<button onclick="document.getElementById('out').textContent = 'Hello clicked'">Say hello</button>
<p id="out">Not clicked</p>
</body></html>`

/** Sends one message and waits for the agent's reply, which the fake CLI writes as JSON. */
async function agentTurn(props: {
  launched: LaunchedApp
  conversationId: string
  calls: { tool: string; args?: Record<string, unknown> }[]
}): Promise<{ pid: number; results: ToolResult[] }> {
  const path = `/api/agent-conversations/${props.conversationId}`
  const before = (
    await props.launched.api<Conversation>({ path })
  ).conversation.messages.filter((message) => message.role === 'agent').length
  await props.launched.api({
    path: `${path}/messages`,
    body: { message: JSON.stringify({ calls: props.calls }) },
  })
  let reply: string | undefined
  await expect
    .poll(
      async () => {
        const view = await props.launched.api<Conversation>({ path })
        const errors = view.conversation.messages.filter(
          (message) => message.role === 'error',
        )
        if (errors.length)
          throw new Error(errors.map((message) => message.text).join('\n'))
        const agent = view.conversation.messages.filter(
          (message) => message.role === 'agent',
        )
        reply = agent.length > before && !view.busy ? agent.at(-1)?.text : undefined
        return Boolean(reply)
      },
      { timeout: 60_000 },
    )
    .toBe(true)
  return JSON.parse(reply ?? '{}') as { pid: number; results: ToolResult[] }
}

test.describe('an agent conversation driving the Browser panel', () => {
  let launched: LaunchedApp
  let site: Server
  let siteUrl: string

  test.beforeAll(async () => {
    site = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end(PAGE)
    })
    await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
    siteUrl = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`
    launched = (await launchApp()).launched
  })

  test.afterAll(async () => {
    await launched?.close()
    site?.close()
  })

  test('opens its own tab, acts by snapshot ref, and keeps one Claude process', async () => {
    await launched.api({
      path: '/api/agent-models/connect-claude',
      body: { account: 'project' },
    })
    const { conversation } = await launched.api<{ conversation: { id: string } }>({
      path: '/api/agent-conversations',
      body: { typeId: 'task', modelId: 'claude-sonnet-5-5', effort: 'low' },
    })

    // Turn 1: open a tab of the agent's own and read the page.
    const first = await agentTurn({
      launched,
      conversationId: conversation.id,
      calls: [
        { tool: 'browser_tabs', args: { action: 'open', url: siteUrl } },
        { tool: 'browser_snapshot' },
      ],
    })
    expect(first.results.map((result) => result.isError)).toEqual([false, false])
    const snapshot = first.results[1]?.text ?? ''
    expect(snapshot).toContain(`URL: ${siteUrl}`)
    const ref = /button "Say hello" \[ref=(e\d+)\]/.exec(snapshot)?.[1]
    expect(ref, snapshot).toBeTruthy()

    // Turn 2: click by ref, find the result, and list tabs.
    const second = await agentTurn({
      launched,
      conversationId: conversation.id,
      calls: [
        { tool: 'browser_click', args: { ref } },
        { tool: 'browser_wait', args: { text: 'Hello clicked' } },
        { tool: 'browser_find', args: { query: 'Hello clicked' } },
        { tool: 'browser_tabs' },
      ],
    })
    expect(second.results.map((result) => result.isError)).toEqual([
      false,
      false,
      false,
      false,
    ])
    expect(second.results[2]?.text).toContain('Hello clicked')
    const tabs = JSON.parse(second.results[3]?.text ?? '{}') as {
      tabs: { url: string; access: string; current?: boolean }[]
    }
    expect(tabs.tabs).toContainEqual(
      expect.objectContaining({ url: siteUrl, access: 'own' }),
    )

    // Both turns went to one warm Claude process that read stream-json input.
    const turns = await launched.claudeTurns()
    expect(turns).toHaveLength(2)
    expect(turns[1]?.pid).toBe(turns[0]?.pid)
    expect(second.pid).toBe(first.pid)
    expect(turns[0]?.args).toContain('--input-format')
  })
})
