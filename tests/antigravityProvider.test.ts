import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import {
  connectAntigravityProvider,
  listAgentModelSettings,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import {
  resumableSessionId,
  storedPerTurnSessionId,
} from '../src/server/agents/claudeStream/claudeStream'
import { createConversationRunner } from '../src/server/agents/conversationRunner/conversationRunner'

const fakeAgy = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs')
const { createInterface } = require('node:readline')
const sessionId = 'native-acp-session'
const emit = (payload) => console.log(JSON.stringify({ jsonrpc: '2.0', ...payload }))
appendFileSync(process.env.AC_TEST_AGY_LOG, JSON.stringify({ argv: process.argv.slice(2) }) + '\\n')
let promptId
let promptText
createInterface({ input: process.stdin }).on('line', (line) => {
  const request = JSON.parse(line)
  const { id, method, params } = request
  const reply = (result) => emit({ id, result })
  appendFileSync(process.env.AC_TEST_AGY_LOG, line + '\\n')
  if (method === 'initialize') return reply({
    protocolVersion: 1,
    agentCapabilities: { sessionCapabilities: { resume: {} } },
  })
  if (method === 'session/new' || method === 'session/resume') {
    if (process.env.AC_TEST_AGY_SIGNED_OUT === '1')
      return emit({ id, error: { code: -32000, message: 'Authentication required' } })
    return reply({
      ...(method === 'session/new' ? { sessionId } : {}),
      configOptions: [
        { id: 'model', category: 'model', currentValue: 'gemini-example', options: [
          { value: 'gemini-example', name: 'Gemini Example' },
        ] },
        { id: 'thinking', category: 'thought_level', currentValue: 'high', options: [
          { value: 'low', name: 'Low' }, { value: 'high', name: 'High' },
        ] },
      ],
      models: {
        currentModelId: 'gemini-example-high',
        availableModels: [
          { modelId: 'gemini-example-low', name: 'Gemini Example (Low)' },
          { modelId: 'gemini-example-high', name: 'Gemini Example (High)' },
        ],
      },
    })
  }
  if (method === 'session/set_config_option') return reply({})
  if (method === 'session/prompt') {
    promptId = id
    promptText = params.prompt[0].text
    if (promptText === 'Cancel this') return
    return emit({
      id: 'permission-1',
      method: 'session/request_permission',
      params: {
        sessionId,
        toolCall: { title: 'Inspect project files', kind: 'execute', rawInput: { command: 'pwd' } },
        options: [
          { kind: 'allow_once', optionId: 'allow-single' },
          { kind: 'reject_once', optionId: 'deny-single' },
        ],
      },
    })
  }
  if (method === 'session/cancel') return emit({ id: promptId, result: { stopReason: 'cancelled' } })
  if (id === 'permission-1' && request.result.outcome.outcome === 'selected') {
    const outcome = request.result.outcome.optionId
    ;['Reply to ', promptText, ': ' + outcome].forEach((text) => emit({
      method: 'session/update',
      params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } },
    }))
    emit({ id: promptId, result: { stopReason: 'end_turn' } })
  }
})
`

async function waitFor<T>(props: {
  read: () => Promise<T>
  until: (value: T) => boolean
}): Promise<{ value: T }> {
  const deadline = Date.now() + 8_000
  let value = await props.read()
  while (!props.until(value) && Date.now() < deadline) {
    await setTimeout(25)
    value = await props.read()
  }
  assert.ok(props.until(value), 'Antigravity turn did not reach the expected state.')
  return { value }
}

test('Antigravity connects, auto-approves tool permissions, resumes, and cancels', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ac-antigravity-test-'))
  const command = join(root, 'fake-agy')
  const log = join(root, 'acp.ndjson')
  await writeFile(command, fakeAgy, { mode: 0o700 })
  const env = {
    AC_AGY_COMMAND: process.env.AC_AGY_COMMAND,
    AC_TEST_AGY_LOG: process.env.AC_TEST_AGY_LOG,
    AC_TEST_AGY_SIGNED_OUT: process.env.AC_TEST_AGY_SIGNED_OUT,
  }
  process.env.AC_AGY_COMMAND = command
  process.env.AC_TEST_AGY_LOG = log
  const runner = createConversationRunner({ root })
  t.after(async () => {
    runner.close()
    Object.entries(env).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    })
    await rm(root, { recursive: true, force: true })
  })

  process.env.AC_TEST_AGY_SIGNED_OUT = '1'
  await assert.rejects(connectAntigravityProvider({ root }), /agy acp --login/)
  assert.deepEqual((await listAgentModelSettings({ root })).configuredProviders, [])
  delete process.env.AC_TEST_AGY_SIGNED_OUT

  const settings = await connectAntigravityProvider({ root })
  const model = settings.models.find(
    (candidate) => candidate.id === settings.defaultModelId,
  )
  assert.equal(model?.runtime, 'antigravity')
  assert.deepEqual(model?.efforts, ['low', 'high'])
  const conversation = await createAgentConversation({
    root,
    input: {
      title: 'ACP conversation',
      typeId: 'task',
      modelId: model?.id,
      effort: 'low',
    },
  })
  const conversationId = conversation.id
  const inspect = () => runner.inspect({ conversationId })

  await runner.send({ conversationId, message: 'First turn' })
  await waitFor({ read: inspect, until: (value) => !value.busy })
  assert.equal(
    (await getAgentConversation({ root, id: conversationId })).dshSessionId,
    'antigravity:native-acp-session',
  )

  await runner.send({ conversationId, message: 'Next turn' })
  const settled = await waitFor({ read: inspect, until: (value) => !value.busy })
  assert.equal(settled.value.approval, null)
  assert.deepEqual(
    settled.value.conversation.messages
      .filter((message) => message.role === 'agent')
      .map((message) => message.text),
    ['Reply to First turn: allow-single', 'Reply to Next turn: allow-single'],
  )

  await runner.send({ conversationId, message: 'Cancel this' })
  await waitFor({
    read: async () =>
      (await readFile(log, 'utf8'))
        .trim()
        .split('\n')
        .map(
          (line) =>
            JSON.parse(line) as {
              method?: string
              params?: { prompt?: { text?: string }[] }
            },
        )
        .some(
          (entry) =>
            entry.method === 'session/prompt' &&
            entry.params?.prompt?.[0]?.text === 'Cancel this',
        ),
    until: Boolean,
  })
  await runner.stop({ conversationId })
  const stopped = await waitFor({ read: inspect, until: (value) => !value.busy })
  assert.equal(stopped.value.approval, null)
  assert.equal(
    stopped.value.conversation.messages.some((message) => message.role === 'error'),
    false,
  )

  const messages = (await readFile(log, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const spawnArgvs = messages
    .filter((entry) => Array.isArray(entry.argv))
    .map((entry) => entry.argv as string[])
  // Model discovery keeps --sandbox and does not skip permissions.
  assert.ok(
    spawnArgvs.some(
      (argv) =>
        argv.includes('--sandbox') && !argv.includes('--dangerously-skip-permissions'),
    ),
  )
  // Agent turns run without --sandbox and with --dangerously-skip-permissions.
  assert.ok(
    spawnArgvs.some(
      (argv) =>
        !argv.includes('--sandbox') && argv.includes('--dangerously-skip-permissions'),
    ),
  )
  assert.ok(
    messages.some(
      (message) =>
        message.method === 'session/resume' &&
        message.params.sessionId === 'native-acp-session',
    ),
  )
  assert.ok(
    messages.some(
      (message) =>
        message.method === 'session/set_config_option' &&
        message.params.configId === 'thinking' &&
        message.params.value === 'low',
    ),
  )
  assert.ok(messages.some((message) => message.method === 'session/cancel'))
})

test('Antigravity session IDs stay separate from Claude and DeepSeek sessions', () => {
  const { sessionId } = storedPerTurnSessionId({
    runtime: 'antigravity',
    sessionId: 'abc',
  })
  assert.equal(resumableSessionId({ runtime: 'antigravity', stored: sessionId }), 'abc')
  assert.equal(resumableSessionId({ runtime: 'dsh', stored: sessionId }), undefined)
  assert.equal(resumableSessionId({ runtime: 'claude', stored: sessionId }), undefined)
  assert.equal(
    resumableSessionId({ runtime: 'antigravity', stored: 'claude:abc' }),
    undefined,
  )
  assert.equal(resumableSessionId({ runtime: 'antigravity', stored: 'abc' }), undefined)
})
