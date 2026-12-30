#!/usr/bin/env node
// A stand-in Claude Code CLI for post videos. It speaks the CLI's stream-json
// protocol like tests/helpers/fakeClaude.mjs, but answers with scripted, natural
// replies from DEMO_CLAUDE_REPLIES: a JSON array of { match, reply, title }.
// The first entry whose `match` the message contains answers it; the naming
// call ("Name this conversation ...") answers with that entry's `title`.
// An entry may also stream its reply as `chunks` (one assistant message each)
// and end the turn with a provider `error`, as a rate limit does: the error
// text, then a failed result.
// An entry's `browser` steps drive the Browser panel through the real browser
// control bridge, as the agent-center-browser MCP server does: each step is
// { action, ...payload, afterMs }, run before the reply, and open_tab's tab id
// is reused by the steps after it.
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(
    JSON.stringify({
      loggedIn: true,
      email: 'demo@example.com',
      subscriptionType: 'max',
    }),
  )
  process.exit(0)
}

const replies = JSON.parse(process.env.DEMO_CLAUDE_REPLIES || '[]')
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const session = flag('--resume') ?? `demo-session-${process.pid}`
const emit = (value) => console.log(JSON.stringify({ session_id: session, ...value }))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// The bridge the Browser MCP server would use, from the turn's --mcp-config.
const browserBridge = () => {
  const file = flag('--mcp-config')
  if (!file) return undefined
  const env = JSON.parse(readFileSync(file, 'utf8')).mcpServers?.['agent-center-browser']
    ?.env
  if (!env?.AGENT_CENTER_BROWSER_CONTROL_URL) return undefined
  return {
    url: env.AGENT_CENTER_BROWSER_CONTROL_URL,
    token: env.AGENT_CENTER_BROWSER_CONTROL_TOKEN,
  }
}

const driveBrowser = async (steps) => {
  const bridge = browserBridge()
  if (!bridge)
    throw new Error('demoClaude: no agent-center-browser server in --mcp-config.')
  let tabId
  for (const { afterMs, ...step } of steps) {
    const response = await fetch(`${bridge.url}/action`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${bridge.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ ...(tabId ? { tabId } : {}), ...step }),
    })
    const body = await response.json()
    if (!response.ok) throw new Error(`demoClaude: ${step.action} failed: ${body.error}`)
    tabId = body.tabId ?? tabId
    await sleep(afterMs ?? 900)
  }
}

const answer = (input) => {
  const naming = input.startsWith('Name this conversation')
  const entry = replies.find((candidate) => input.includes(candidate.match))
  if (naming)
    return entry?.title ?? input.split('\n').at(-1).split(' ').slice(0, 4).join(' ')
  return entry ?? { reply: 'Done.' }
}

const turn = async (input) => {
  const entry = answer(input)
  if (typeof entry === 'string') {
    emit({ type: 'result', subtype: 'success', is_error: false, result: entry })
    return
  }
  const chunks = entry.chunks ?? [entry.reply]
  const text = (value) => ({
    type: 'assistant',
    message: { content: [{ type: 'text', text: value }] },
  })
  if (flag('--output-format') !== 'json') {
    emit({ type: 'system', subtype: 'init' })
    if (entry.browser) await driveBrowser(entry.browser)
    if (entry.tools) {
      for (const [index, tool] of entry.tools.entries()) {
        const id = `toolu_demo_${process.pid}_${index}`
        await sleep(Number(tool.beforeMs ?? 600))
        emit({
          type: 'assistant',
          message: {
            content: [{ type: 'tool_use', id, name: tool.name, input: tool.input }],
          },
        })
        await sleep(Number(tool.afterMs ?? 1200))
        emit({
          type: 'user',
          message: {
            content: [{ type: 'tool_result', tool_use_id: id, content: tool.result }],
          },
        })
      }
    }
    for (const chunk of chunks) {
      await sleep(Number(process.env.DEMO_CLAUDE_DELAY_MS ?? 900))
      emit(text(chunk))
    }
    if (entry.error) {
      await sleep(Number(process.env.DEMO_CLAUDE_DELAY_MS ?? 900))
      emit(text(entry.error))
    }
  }
  if (entry.error)
    emit({ type: 'result', subtype: 'success', is_error: true, result: entry.error })
  else
    emit({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: chunks.join('\n\n'),
    })
}

let queue = Promise.resolve()
const enqueue = (input) => {
  queue = queue.then(() => turn(input))
}
if (args.includes('--input-format')) {
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return
    const content = JSON.parse(line).message.content
    enqueue(
      typeof content === 'string'
        ? content
        : content.map((block) => block.text ?? '').join(''),
    )
  })
} else {
  let input = ''
  process.stdin.on('data', (chunk) => {
    input += chunk
  })
  process.stdin.on('end', () => {
    enqueue(input.trim())
    void queue.then(() => process.exit(0))
  })
}
