#!/usr/bin/env node
// A stand-in Codex CLI for the end-to-end tests. `codex app-server --listen
// stdio://` speaks JSON-RPC over stdio, as the real app server does, with
// just enough of the protocol for Agent Center's client: initialize,
// account/read, thread/start, thread/resume, turn/start and turn/interrupt.
//
// A turn whose input holds Agent Center handoff instructions reads the
// assignment and submits a completed report through the handoff MCP server
// named in the `-c mcp_servers.<name>.*` arguments, like a well-behaved
// implementation agent. When the instructions hold "request-permission:<command>"
// (to the end of that line), the turn first asks for approval to run that
// command with an item/commandExecution/requestApproval request and waits for
// the answer: "accept" or "acceptForSession" goes on to the report, and
// "decline" submits a blocked report instead. Any other input gets
// "Fake Codex received: <input>". Every turn is appended to FAKE_CODEX_RECORD.
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
/** The subcommand, after any leading `-c key=value` overrides (Codex takes them first). */
const subcommand = args.find((arg, index) => arg !== '-c' && args[index - 1] !== '-c')
if (subcommand !== 'app-server') {
  // Status probes such as `codex login status` only need to succeed.
  console.log('Logged in using ChatGPT')
  process.exit(0)
}

/** The MCP servers Agent Center passed as `-c mcp_servers.<key>.<field>=<toml>`. */
const servers = {}
args.forEach((arg, index) => {
  if (args[index - 1] !== '-c') return
  const match = /^mcp_servers\.([A-Za-z0-9_]+)\.(command|args|env)=(.*)$/s.exec(arg)
  if (!match) return
  const [, key, field, value] = match
  const server = (servers[key] ??= { command: '', args: [], env: {} })
  if (field === 'command') server.command = JSON.parse(value)
  else if (field === 'args') server.args = JSON.parse(value)
  else
    for (const entry of value.matchAll(/([A-Za-z0-9_]+) = ("(?:[^"\\]|\\.)*")/g))
      server.env[entry[1]] = JSON.parse(entry[2])
})

const sdk = (path) =>
  import(
    pathToFileURL(join(process.env.FAKE_CLAUDE_SDK_DIR ?? '', 'dist', 'esm', path)).href
  )

const clients = new Map()
const connect = async (key) => {
  if (clients.has(key)) return clients.get(key)
  const server = servers[key]
  if (!server) throw new Error(`No ${key} MCP server was configured.`)
  const { Client } = await sdk('client/index.js')
  const { StdioClientTransport } = await sdk('client/stdio.js')
  const client = new Client({ name: 'fake-codex', version: '0.0.0' })
  await client.connect(
    new StdioClientTransport({
      command: server.command,
      args: server.args,
      env: { ...process.env, ...server.env },
    }),
  )
  clients.set(key, client)
  return client
}
const callTool = async (name, toolArgs = {}) => {
  const client = await connect('agent_center_handoffs')
  const result = await client.callTool({ name, arguments: toolArgs })
  if (result.isError) throw new Error(JSON.stringify(result.content))
  return result
}

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
const notify = (method, params) => send({ method, params })

let serverRequest = 0
const awaiting = new Map()
/** Sends a request to Agent Center and resolves with its answer. */
const ask = (method, params) =>
  new Promise((resolve) => {
    const id = `fake-codex-${process.pid}-${++serverRequest}`
    awaiting.set(id, resolve)
    send({ id, method, params })
  })

let threadId = null
let current = null

const report = (outcome, summary) => ({
  outcome,
  summary,
  acceptanceCriteria: [],
  tests: [{ command: 'npm run test', result: 'not_run', details: 'Fake provider.' }],
})

const runTurn = async (turn, input) => {
  notify('turn/started', { threadId, turn: { id: turn.id, status: 'inProgress' } })
  let text = `Fake Codex received: ${input.trim()}`
  if (input.includes('Agent Center handoff instructions')) {
    const permission = /request-permission:(.+)$/m.exec(input)
    let decision = 'accept'
    if (permission) {
      const answer = await ask('item/commandExecution/requestApproval', {
        threadId,
        turnId: turn.id,
        itemId: `command-${turn.id}`,
        command: permission[1].trim(),
        cwd: process.cwd(),
        reason: `Run ${permission[1].trim()} outside the sandbox`,
      })
      decision = answer?.decision ?? 'decline'
    }
    if (turn.interrupted) return
    await callTool('handoff_get_assignment')
    const allowed = decision === 'accept' || decision === 'acceptForSession'
    await callTool('handoff_submit_report', {
      report: allowed
        ? report('completed', `Fake Codex implemented the handoff (${decision}).`)
        : report('blocked', 'The person declined the command, so the work stopped.'),
    })
    text = allowed ? 'Reported the handoff.' : 'Stopped: the command was declined.'
  }
  if (turn.interrupted) return
  notify('item/agentMessage/delta', { threadId, turnId: turn.id, delta: text })
  notify('turn/completed', { threadId, turn: { id: turn.id, status: 'completed' } })
  if (process.env.FAKE_CODEX_RECORD)
    appendFileSync(
      process.env.FAKE_CODEX_RECORD,
      `${JSON.stringify({ pid: process.pid, input })}\n`,
    )
}

const handle = async (message) => {
  if (message.id !== undefined && !message.method) {
    const resolve = awaiting.get(message.id)
    awaiting.delete(message.id)
    resolve?.(message.result)
    return
  }
  const reply = (result) => send({ id: message.id, result })
  switch (message.method) {
    case 'initialize':
      return reply({ userAgent: 'fake-codex' })
    case 'initialized':
      return
    case 'account/read':
      return reply({
        account: { type: 'chatgpt', email: 'e2e@example.com', planType: 'pro' },
        requiresOpenaiAuth: false,
      })
    case 'thread/start':
      threadId = `fake-thread-${process.pid}`
      return reply({ thread: { id: threadId } })
    case 'thread/resume':
      threadId = message.params?.threadId ?? threadId
      return reply({ thread: { id: threadId } })
    case 'turn/start': {
      const turn = { id: `fake-turn-${process.pid}-${Date.now()}`, interrupted: false }
      current = turn
      reply({ turn: { id: turn.id, status: 'inProgress' } })
      const input = (message.params?.input ?? [])
        .map((item) => (typeof item?.text === 'string' ? item.text : ''))
        .join('\n')
      void runTurn(turn, input).catch((error) => {
        notify('turn/completed', {
          threadId,
          turn: { id: turn.id, status: 'failed', error: { message: String(error) } },
        })
      })
      return
    }
    case 'turn/interrupt':
      if (current) {
        current.interrupted = true
        notify('turn/completed', {
          threadId,
          turn: { id: current.id, status: 'interrupted' },
        })
      }
      return reply({})
    default:
      if (message.id !== undefined)
        send({ id: message.id, error: { code: -32601, message: 'Not implemented.' } })
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  void handle(message)
})
