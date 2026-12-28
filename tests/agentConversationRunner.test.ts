import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import assert from 'node:assert/strict'
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { flushActivityQueue } from '../src/core/activity/activityQueue/activityQueue'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { reconcileActivity } from '../src/core/activity/reconcileActivity/reconcileActivity'
import {
  listActivityEvents,
  readDevelopmentSession,
} from '../src/core/activity/activityStorage/activityStorage'

import {
  createAgentConversation,
  getAgentConversation,
  updateAgentConversation,
  updateAgentConversationRuntime,
} from '../src/core/agents/agentConversations/agentConversations'
import { createAgentType } from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import {
  readAgentModelSettings,
  writeAgentModelSettings,
} from '../src/core/agents/agentModelSettings/agentModelSettingsStore/agentModelSettingsStore'
import { createConversationRunner } from '../src/server/agents/conversationRunner/conversationRunner'
import { decodeAttachments } from '../src/server/agents/attachments/attachments'

import { writeProjectConfig } from './helpers/fixtures'

// The default DeepSeek model is configured for an API key. Tests use a fake
// CLI, so a placeholder key only satisfies the readiness check.
process.env.DEEPSEEK_API_KEY ??= 'test-key'

const createTempRoot = async (): Promise<{
  root: string
  cleanup: () => Promise<void>
}> => {
  const root = await mkdtemp(join(tmpdir(), 'agent-conversation-runner-test-'))
  return { root, cleanup: async () => rm(root, { recursive: true, force: true }) }
}

const fakeDsh = `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
const patchIndex = args.indexOf('--patch')
const patch = patchIndex >= 0 ? fs.readFileSync(args[patchIndex + 1], 'utf8') : ''
const prompt = process.env.AC_AGENT_PROMPT_FILE ? fs.readFileSync(process.env.AC_AGENT_PROMPT_FILE, 'utf8') : ''
const recordPath = process.env.FAKE_DSH_RECORD
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => { input += chunk })
process.stdin.on('end', () => {
  if (recordPath) {
    fs.writeFileSync(recordPath, JSON.stringify({
      cwd: process.cwd(),
      args,
      stdin: input,
      env: {
        AC_ROOT: process.env.AC_ROOT ?? null,
        AC_FEATURE_ID: process.env.AC_FEATURE_ID ?? null,
        AC_CONVERSATION_ID: process.env.AC_CONVERSATION_ID ?? null,
        AC_AGENT_TYPE_NAME: process.env.AC_AGENT_TYPE_NAME ?? null,
        prompt,
        patch,
      },
    }, null, 2))
  }
  console.log(JSON.stringify({ type: 'session', sessionId: 'fake-dsh-session' }))
  console.log(JSON.stringify({ type: 'status', phase: 'turn_start', turn: 1 }))
  console.log(JSON.stringify({ type: 'status', phase: 'step_start', turn: 1, step: 1 }))
  if (process.env.FAKE_DSH_ACTIVITY === '1') {
    console.log(JSON.stringify({ type: 'tool_call', callId: 'call-1', tool: 'read', input: { path: 'hello.ts' } }))
    console.log(JSON.stringify({ type: 'tool_result', callId: 'call-1', result: 'ok' }))
  }
  if (process.env.FAKE_DSH_HANG === '1') {
    setInterval(() => {}, 1000)
    return
  }
  setTimeout(() => {
    if (process.env.FAKE_DSH_ERROR === '1') {
      console.log(JSON.stringify({ type: 'final', reason: { kind: 'error', error: { message: 'Fake runtime failed.' } }, text: '' }))
    } else {
      console.log(JSON.stringify({ type: 'final', sessionId: 'fake-dsh-session', reason: { kind: 'completed' }, text: 'Fake agent reply.' }))
    }
  }, 150)
})
`

const fakeCodex = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const recordDir = process.env.FAKE_CODEX_RECORD_DIR
const record = (name, data) => {
  if (!recordDir) return
  fs.writeFileSync(path.join(recordDir, name + '.json'), JSON.stringify(data, null, 2))
}
let turnCount = 0
let lastTurn
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let message
  try { message = JSON.parse(line) } catch { return }
  if (message.id === undefined) return
  const reply = (result) => console.log(JSON.stringify({ id: message.id, result }))
  if (message.method === 'initialize') return reply({})
  if (message.method === 'account/read') return reply({ account: { type: 'test' }, requiresOpenaiAuth: true })
  if (message.method === 'thread/start') {
    record('thread-start', { cwd: process.cwd(), argv: process.argv.slice(2), params: message.params, env: {
      AC_ROOT: process.env.AC_ROOT ?? null,
      AC_FEATURE_ID: process.env.AC_FEATURE_ID ?? null,
      AC_CONVERSATION_ID: process.env.AC_CONVERSATION_ID ?? null,
    } })
    return reply({ thread: { id: 'thread-fake' } })
  }
  if (message.method === 'thread/resume') {
    record('thread-resume', { cwd: process.cwd(), params: message.params })
    return reply({ thread: { id: message.params.threadId } })
  }
  if (message.method === 'turn/start') {
    lastTurn = 'turn-' + (++turnCount)
    record('turn-start', { params: message.params })
    if (message.params.input[0].text === 'Stop while starting.') {
      setTimeout(() => reply({ turn: { id: lastTurn } }), 250)
      return
    }
    reply({ turn: { id: lastTurn } })
    if (process.env.FAKE_CODEX_ACTIVITY === '1') {
      console.log(JSON.stringify({ method: 'item/started', params: { item: { id: 'cmd-1', type: 'commandExecution', command: 'pwd' } } }))
      console.log(JSON.stringify({ method: 'item/completed', params: { item: { id: 'cmd-1', type: 'commandExecution', status: 'completed', command: 'pwd' } } }))
    }
    if (process.env.FAKE_CODEX_IMAGE)
      console.log(JSON.stringify({ method: 'item/completed', params: { item: { id: 'img-1', type: 'imageGeneration', status: 'completed', revisedPrompt: null, failure: null, result: '', savedPath: process.env.FAKE_CODEX_IMAGE } } }))
    if (process.env.FAKE_CODEX_HANG === '1') return
    console.log(JSON.stringify({ method: 'item/agentMessage/delta', params: { delta: 'Fake ' } }))
    setTimeout(() => {
      console.log(JSON.stringify({ method: 'item/agentMessage/delta', params: { delta: 'codex reply.' } }))
      const failed = process.env.FAKE_CODEX_ERROR === '1'
      console.log(JSON.stringify({ method: 'turn/completed', params: { turn: { id: lastTurn, status: failed ? 'failed' : 'completed', ...(failed ? { error: { message: 'You have hit your usage limit.' } } : {}) } } }))
    }, 20)
    return
  }
  if (message.method === 'turn/interrupt') {
    if (message.params.threadId !== 'thread-fake' || message.params.turnId !== lastTurn) {
      console.log(JSON.stringify({ id: message.id, error: { message: 'Invalid or missing turnId' } }))
      return
    }
    record('turn-interrupt', { params: message.params })
    console.log(JSON.stringify({ method: 'turn/completed', params: { turn: { id: lastTurn, status: 'interrupted' } } }))
    return reply({})
  }
  return reply({})
})
`

const writeExecutable = async (props: {
  root: string
  name: string
  source: string
}): Promise<string> => {
  const path = join(props.root, props.name)
  await writeFile(path, props.source, 'utf8')
  await chmod(path, 0o755)
  return path
}

const readJson = async (path: string): Promise<any> =>
  JSON.parse(await readFile(path, 'utf8'))

const waitFor = async (props: {
  check: () => Promise<boolean>
  label: string
}): Promise<void> => {
  const deadline = Date.now() + 8000
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  throw new Error(`Timed out waiting for ${props.label}.`)
}

const createConversationFixture = async (props: {
  root: string
  modelId?: string
  effort?: string
}) => {
  const { type } = await createAgentType({
    root: props.root,
    input: {
      name: 'Release notes',
      description: 'Writes release notes.',
      systemPrompt: 'You write concise release notes.',
      defaultModelId: props.modelId ?? 'deepseek-flash',
      defaultEffort: 'high',
    },
  })
  const conversation = await createAgentConversation({
    root: props.root,
    input: {
      typeId: type.id,
      title: 'Release notes for v1',
      ...(props.modelId ? { modelId: props.modelId } : {}),
      ...(props.effort ? { effort: props.effort } : {}),
    },
  })
  return { type, conversation }
}

test('runs a DeepSeek conversation at the repo root with the snapshot prompt, model, and effort', async () => {
  const fixture = await createTempRoot()
  const recordPath = join(fixture.root, 'dsh-record.json')
  process.env.FAKE_DSH_RECORD = recordPath
  const dsh = await writeExecutable({
    root: fixture.root,
    name: 'fake-dsh',
    source: fakeDsh,
  })
  const runner = createConversationRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      effort: 'high',
    })
    await runner.send({ conversationId: conversation.id, message: 'Write the notes.' })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'agent'),
      label: 'the final agent message',
    })

    const record = await readJson(recordPath)
    assert.equal(record.cwd, await realpath(fixture.root))
    assert.equal(record.stdin, 'Write the notes.\n')
    assert.equal(record.env.AC_ROOT, fixture.root)
    assert.equal(record.env.AC_FEATURE_ID, null)
    assert.equal(record.env.AC_CONVERSATION_ID, conversation.id)
    assert.equal(record.env.AC_AGENT_TYPE_NAME, 'Release notes')
    assert.match(record.env.prompt, /general-purpose repository agent/)
    assert.match(record.env.prompt, /You write concise release notes\./)
    assert.match(record.env.patch, /model: "deepseek-flash"/)
    assert.match(record.env.patch, /reasoningEffort: "high"/)
    assert.match(record.env.patch, /agent-context\/index\.js/)
    assert.ok(record.args.includes('workspace-write'))
    assert.ok(record.args.includes('--approval-policy'))
    assert.equal(record.args.includes('--add-dir'), false)
    assert.equal(record.args.includes('--session-id'), false)
  } finally {
    runner.close()
    delete process.env.FAKE_DSH_RECORD
    await fixture.cleanup()
  }
})

test('streams a working state and records the final DeepSeek reply', async () => {
  const fixture = await createTempRoot()
  const dsh = await writeExecutable({
    root: fixture.root,
    name: 'fake-dsh',
    source: fakeDsh,
  })
  const runner = createConversationRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const { conversation } = await createConversationFixture({ root: fixture.root })
    await runner.send({ conversationId: conversation.id, message: 'Hello.' })
    const working = await runner.inspect({ conversationId: conversation.id })
    assert.equal(working.busy, true)
    assert.ok(working.conversation.workingSince)

    await waitFor({
      check: async () => {
        const { conversation: current } = await runner.inspect({
          conversationId: conversation.id,
        })
        return current.messages.some((message) => message.role === 'agent')
      },
      label: 'the final reply',
    })
    const done = await runner.inspect({ conversationId: conversation.id })
    assert.equal(done.busy, false)
    assert.equal(done.progress, '')
    assert.equal(done.runtimeError, null)
    assert.deepEqual(
      done.conversation.messages.map((message) => message.role),
      ['user', 'agent'],
    )
    assert.equal(done.conversation.messages[1].text, 'Fake agent reply.')
    assert.equal(done.conversation.dshSessionId, 'fake-dsh-session')
    assert.equal(done.conversation.workingSince, undefined)
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('records a truthful runtime error instead of a reply', async () => {
  const fixture = await createTempRoot()
  process.env.FAKE_DSH_ERROR = '1'
  const dsh = await writeExecutable({
    root: fixture.root,
    name: 'fake-dsh',
    source: fakeDsh,
  })
  const runner = createConversationRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const { conversation } = await createConversationFixture({ root: fixture.root })
    await runner.send({ conversationId: conversation.id, message: 'Hello.' })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'error'),
      label: 'the runtime error message',
    })
    const current = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.equal(
      current.messages.some((message) => message.role === 'agent'),
      false,
    )
    assert.equal(current.messages.at(-1)?.text, 'Fake runtime failed.')
    assert.equal(current.lastError, 'Fake runtime failed.')
    assert.equal(current.workingSince, undefined)
  } finally {
    runner.close()
    delete process.env.FAKE_DSH_ERROR
    await fixture.cleanup()
  }
})

test('stops an active DeepSeek turn without recording a reply', async () => {
  const fixture = await createTempRoot()
  process.env.FAKE_DSH_HANG = '1'
  const dsh = await writeExecutable({
    root: fixture.root,
    name: 'fake-dsh',
    source: fakeDsh,
  })
  const runner = createConversationRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const { conversation } = await createConversationFixture({ root: fixture.root })
    await runner.send({ conversationId: conversation.id, message: 'Keep going.' })
    await waitFor({
      check: async () => (await runner.inspect({ conversationId: conversation.id })).busy,
      label: 'the working state',
    })
    const stopped = await runner.stop({ conversationId: conversation.id })
    assert.deepEqual(stopped, { stopped: true })
    await waitFor({
      check: async () =>
        !(await runner.inspect({ conversationId: conversation.id })).busy,
      label: 'the turn to stop',
    })
    const current = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.deepEqual(
      current.messages.map((message) => message.role),
      ['user'],
    )
    assert.equal(current.workingSince, undefined)
  } finally {
    runner.close()
    delete process.env.FAKE_DSH_HANG
    await fixture.cleanup()
  }
})

test('rejects an unavailable runtime before delivering the message', async () => {
  const fixture = await createTempRoot()
  const runner = createConversationRunner({
    root: fixture.root,
    dshCommand: join(fixture.root, 'missing-dsh'),
  })
  try {
    const { conversation } = await createConversationFixture({ root: fixture.root })
    await assert.rejects(
      runner.send({ conversationId: conversation.id, message: 'Hello.' }),
      /CLI was not found/,
    )
    const current = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.deepEqual(current.messages, [])
    assert.equal(current.workingSince, undefined)
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('rejects a disabled model or unsupported effort and keeps the conversation settings', async () => {
  const fixture = await createTempRoot()
  const dsh = await writeExecutable({
    root: fixture.root,
    name: 'fake-dsh',
    source: fakeDsh,
  })
  const runner = createConversationRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const { conversation } = await createConversationFixture({ root: fixture.root })

    const disabled = await updateAgentConversation({
      root: fixture.root,
      id: conversation.id,
      input: { modelId: 'model-that-is-not-enabled' },
    })
    await assert.rejects(
      runner.send({ conversationId: conversation.id, message: 'Hello.' }),
      /is not enabled/,
    )
    const afterModel = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.equal(afterModel.modelId, 'model-that-is-not-enabled')
    assert.equal(afterModel.messages.length, 0)

    await updateAgentConversation({
      root: fixture.root,
      id: disabled.id,
      input: { modelId: 'deepseek-flash', effort: 'ultra' },
    })
    await assert.rejects(
      runner.send({ conversationId: conversation.id, message: 'Hello.' }),
      /supports .* effort/,
    )
    const afterEffort = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.equal(afterEffort.effort, 'ultra')
    assert.equal(afterEffort.messages.length, 0)
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('attaches an image Codex generated to the agent reply', async () => {
  const fixture = await createTempRoot()
  const image = join(fixture.root, 'generated', 'logo.png')
  await mkdir(join(fixture.root, 'generated'), { recursive: true })
  await writeFile(image, 'png-bytes')
  process.env.FAKE_CODEX_IMAGE = image
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const runner = createConversationRunner({ root: fixture.root, command: codex })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
      effort: 'high',
    })
    await runner.send({ conversationId: conversation.id, message: 'Make a logo.' })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'agent'),
      label: 'the Codex reply',
    })
    const reply = (
      await getAgentConversation({ root: fixture.root, id: conversation.id })
    ).messages.find((message) => message.role === 'agent')
    assert.equal(reply?.text, 'Fake codex reply.')
    assert.equal(reply?.attachments?.length, 1)
    assert.equal(reply?.attachments?.[0]?.name, 'logo.png')
    const stored = join(
      projectDataDirectory({ root: fixture.root }),
      'conversation-attachments',
      conversation.id,
      reply?.attachments?.[0]?.id ?? '',
    )
    assert.equal(await readFile(stored, 'utf8'), 'png-bytes')
  } finally {
    runner.close()
    delete process.env.FAKE_CODEX_IMAGE
    await fixture.cleanup()
  }
})

test('starts a Codex thread with the composed prompt, model, effort, and repo-root cwd', async () => {
  const fixture = await createTempRoot()
  const recordDir = join(fixture.root, 'codex-records')
  await mkdir(recordDir, { recursive: true })
  process.env.FAKE_CODEX_RECORD_DIR = recordDir
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const runner = createConversationRunner({ root: fixture.root, command: codex })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
      effort: 'high',
    })
    await runner.send({ conversationId: conversation.id, message: 'Write the notes.' })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'agent'),
      label: 'the Codex reply',
    })

    const start = await readJson(join(recordDir, 'thread-start.json'))
    assert.equal(start.cwd, await realpath(fixture.root))
    assert.equal(start.params.cwd, fixture.root)
    assert.equal(start.params.model, 'gpt-6.1-terra')
    assert.equal(start.params.approvalPolicy, 'never')
    assert.deepEqual(start.argv.slice(0, 3), [
      '-c',
      'sandbox_mode="danger-full-access"',
      'app-server',
    ])
    assert.match(start.params.developerInstructions, /general-purpose repository agent/)
    assert.match(start.params.developerInstructions, /You write concise release notes\./)
    assert.equal(start.env.AC_FEATURE_ID, null)
    assert.equal(start.env.AC_CONVERSATION_ID, conversation.id)

    const turn = await readJson(join(recordDir, 'turn-start.json'))
    assert.equal(turn.params.model, 'gpt-6.1-terra')
    assert.equal(turn.params.effort, 'high')
    assert.equal(turn.params.input[0].text, 'Write the notes.')

    const current = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.equal(current.threadId, 'thread-fake')
    assert.equal(current.messages.at(-1)?.text, 'Fake codex reply.')

    // A second turn resumes the same thread instead of starting a new one.
    await rm(recordDir, { recursive: true, force: true })
    await mkdir(recordDir, { recursive: true })
    await runner.send({ conversationId: conversation.id, message: 'Again.' })
    await waitFor({
      check: async () =>
        (await getAgentConversation({ root: fixture.root, id: conversation.id })).messages
          .length === 4,
      label: 'the second Codex reply',
    })
    const resumed = await readJson(join(recordDir, 'thread-resume.json'))
    assert.equal(resumed.params.threadId, 'thread-fake')
    await assert.rejects(readFile(join(recordDir, 'thread-start.json'), 'utf8'))
  } finally {
    runner.close()
    delete process.env.FAKE_CODEX_RECORD_DIR
    await fixture.cleanup()
  }
})

test('records the Codex failure reason instead of a generic turn status', async () => {
  const fixture = await createTempRoot()
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const runner = createConversationRunner({ root: fixture.root, command: codex })
  process.env.FAKE_CODEX_ERROR = '1'
  try {
    // Only OpenAI is connected, so the spent account has no model to move to.
    const { settings } = await readAgentModelSettings({ root: fixture.root })
    await writeAgentModelSettings({
      root: fixture.root,
      settings: { ...settings, configuredProviders: ['OpenAI'] },
    })
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
      effort: 'medium',
    })
    await runner.send({ conversationId: conversation.id, message: 'Write the notes.' })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'error'),
      label: 'the recorded Codex failure',
    })
    // Give a fallback the chance to run, which it must not.
    await new Promise((resolve) => setTimeout(resolve, 300))

    const current = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.deepEqual(
      current.messages.map((message) => message.role),
      ['user', 'agent', 'error'],
    )
    assert.equal(current.messages[1]?.text, 'Fake codex reply.')
    assert.equal(current.messages.at(-1)?.role, 'error')
    assert.match(String(current.messages.at(-1)?.text), /^Codex usage limit reached\./)
    assert.equal(current.lastError, current.messages.at(-1)?.text)
  } finally {
    runner.close()
    delete process.env.FAKE_CODEX_ERROR
    await fixture.cleanup()
  }
})

test('a conversation whose model ran out of credits moves to the cheapest other model and retries', async () => {
  const fixture = await createTempRoot()
  const recordPath = join(fixture.root, 'dsh-record.json')
  process.env.FAKE_DSH_RECORD = recordPath
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const dsh = await writeExecutable({
    root: fixture.root,
    name: 'fake-dsh',
    source: fakeDsh,
  })
  const runner = createConversationRunner({
    root: fixture.root,
    command: codex,
    dshCommand: dsh,
  })
  process.env.FAKE_CODEX_ERROR = '1'
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
      effort: 'medium',
    })
    await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [
        { role: 'user', text: 'We ship v1 on Friday.' },
        { role: 'agent', text: 'Noted: v1 ships Friday.' },
      ],
    })
    await runner.send({ conversationId: conversation.id, message: 'Write the notes.' })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.text === 'Fake agent reply.'),
      label: 'the reply from the fallback model',
    })

    const current = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.equal(current.modelId, 'deepseek-flash')
    assert.deepEqual(
      current.messages.map((message) => message.role),
      ['user', 'agent', 'user', 'agent', 'error', 'agent', 'agent'],
    )
    // The person's message is not repeated; a notice says which model took over.
    assert.equal(current.messages.filter((message) => message.role === 'user').length, 2)
    assert.match(
      String(current.messages[5]?.text),
      /ran out of credits, so this conversation moved to .*DeepSeek/i,
    )
    assert.equal(current.lastError, undefined)
    // DeepSeek cannot resume the Codex thread, so it gets the message with context.
    const record = await readJson(recordPath)
    assert.match(record.stdin, /moved to you from/)
    assert.match(
      record.stdin,
      /Person: We ship v1 on Friday\.\nAgent: Noted: v1 ships Friday\./,
    )
    assert.match(record.stdin, /Write the notes\.\n$/)
  } finally {
    runner.close()
    delete process.env.FAKE_CODEX_ERROR
    delete process.env.FAKE_DSH_RECORD
    await fixture.cleanup()
  }
})

test('stops an active Codex turn through turn/interrupt', async () => {
  const fixture = await createTempRoot()
  const recordDir = join(fixture.root, 'codex-records')
  await mkdir(recordDir, { recursive: true })
  process.env.FAKE_CODEX_RECORD_DIR = recordDir
  process.env.FAKE_CODEX_HANG = '1'
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const runner = createConversationRunner({ root: fixture.root, command: codex })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
    })
    await runner.send({ conversationId: conversation.id, message: 'Keep going.' })
    await waitFor({
      check: async () => (await runner.inspect({ conversationId: conversation.id })).busy,
      label: 'the Codex working state',
    })
    const stopped = await runner.stop({ conversationId: conversation.id })
    assert.deepEqual(stopped, { stopped: true })
    await waitFor({
      check: async () =>
        !(await runner.inspect({ conversationId: conversation.id })).busy,
      label: 'the Codex turn to stop',
    })
    const interrupt = await readJson(join(recordDir, 'turn-interrupt.json'))
    assert.deepEqual(interrupt.params, { threadId: 'thread-fake', turnId: 'turn-1' })

    // Stop a second turn before its start response arrives. The interrupt must
    // wait for the new ID instead of reusing the preceding turn's ID.
    const sending = runner.send({
      conversationId: conversation.id,
      message: 'Stop while starting.',
    })
    await waitFor({
      check: async () =>
        (await readJson(join(recordDir, 'turn-start.json'))).params.input[0].text ===
        'Stop while starting.',
      label: 'the second Codex start request',
    })
    assert.deepEqual(await runner.stop({ conversationId: conversation.id }), {
      stopped: true,
    })
    await sending
    await waitFor({
      check: async () =>
        !(await runner.inspect({ conversationId: conversation.id })).busy,
      label: 'the second Codex turn to stop',
    })
    assert.deepEqual((await readJson(join(recordDir, 'turn-interrupt.json'))).params, {
      threadId: 'thread-fake',
      turnId: 'turn-2',
    })
    const current = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.deepEqual(
      current.messages.map((message) => message.role),
      ['user', 'user'],
    )
    assert.equal(current.workingSince, undefined)
  } finally {
    runner.close()
    delete process.env.FAKE_CODEX_RECORD_DIR
    delete process.env.FAKE_CODEX_HANG
    await fixture.cleanup()
  }
})

test('inspect clears a stale working state left by a previous server', async () => {
  const fixture = await createTempRoot()
  const runner = createConversationRunner({ root: fixture.root })
  try {
    const { conversation } = await createConversationFixture({ root: fixture.root })
    await updateAgentConversationRuntime({
      root: fixture.root,
      id: conversation.id,
      patch: { workingSince: '2026-01-01T00:00:00.000Z' },
    })
    const inspected = await runner.inspect({ conversationId: conversation.id })
    assert.equal(inspected.busy, false)
    assert.equal(inspected.conversation.workingSince, undefined)
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('the DSH agent-context plugin injects the conversation prompt', async () => {
  const fixture = await createTempRoot()
  const promptFile = join(fixture.root, 'prompt.md')
  await writeFile(promptFile, 'You write concise release notes.', 'utf8')
  process.env.AC_AGENT_PROMPT_FILE = promptFile
  process.env.AC_AGENT_TYPE_NAME = 'Release notes'
  process.env.AC_CONVERSATION_ID = 'conversation-1'
  try {
    const pluginUrl = new URL('../dsh-plugins/agent-context/index.js', import.meta.url)
      .href
    const plugin = (await import(pluginUrl)) as {
      inject: string[]
      apply: (ctx: {
        systemPrompt: {
          section: (section: { name: string; order: number; text: string }) => void
        }
        on: () => void
      }) => void
    }
    assert.deepEqual(plugin.inject, ['systemPrompt'])
    const sections: { name: string; order: number; text: string }[] = []
    plugin.apply({
      systemPrompt: { section: (section) => sections.push(section) },
      on: () => undefined,
    })
    assert.equal(sections.length, 1)
    assert.equal(sections[0].name, 'agent-center:agent-context')
    assert.equal(sections[0].order, 20)
    assert.match(sections[0].text, /Release notes/)
    assert.match(sections[0].text, /conversation-1/)
    assert.match(sections[0].text, /You write concise release notes\./)
  } finally {
    delete process.env.AC_AGENT_PROMPT_FILE
    delete process.env.AC_AGENT_TYPE_NAME
    delete process.env.AC_CONVERSATION_ID
    await fixture.cleanup()
  }
})

for (const provider of ['dsh', 'codex'] as const) {
  test(`${provider} receives attachment paths and preserves the exact files`, async () => {
    const fixture = await createTempRoot()
    const recordPath = join(fixture.root, 'attachment-record.json')
    const recordDir = join(fixture.root, 'records')
    await mkdir(recordDir)
    process.env.FAKE_DSH_RECORD = recordPath
    process.env.FAKE_CODEX_RECORD_DIR = recordDir
    const executable = await writeExecutable({
      root: fixture.root,
      name: `fake-${provider}`,
      source: provider === 'dsh' ? fakeDsh : fakeCodex,
    })
    const runner = createConversationRunner({
      root: fixture.root,
      ...(provider === 'dsh' ? { dshCommand: executable } : { command: executable }),
    })
    try {
      const { conversation } = await createConversationFixture({
        root: fixture.root,
        ...(provider === 'codex' ? { modelId: 'gpt-6.1-terra' } : {}),
      })
      await runner.send({
        conversationId: conversation.id,
        message: '',
        attachments: [
          { name: 'notes.txt', data: Buffer.from('file contents').toString('base64') },
        ],
      })
      await waitFor({
        check: async () =>
          (
            await getAgentConversation({ root: fixture.root, id: conversation.id })
          ).messages.some((message) => message.role === 'agent'),
        label: 'attachment response',
      })
      const saved = await getAgentConversation({
        root: fixture.root,
        id: conversation.id,
      })
      const attachment = saved.messages[0].attachments?.[0]
      assert.ok(attachment)
      const path = join(
        projectDataDirectory({ root: fixture.root }),
        'conversation-attachments',
        conversation.id,
        attachment.id,
      )
      assert.equal(await readFile(path, 'utf8'), 'file contents')
      const record = await readJson(
        provider === 'dsh' ? recordPath : join(recordDir, 'turn-start.json'),
      )
      const input = provider === 'dsh' ? record.stdin : record.params.input[0].text
      assert.ok(input.includes(path))
      assert.ok(input.includes('notes.txt'))
      await assert.rejects(
        runner.send({
          conversationId: conversation.id,
          message: 'bad',
          attachments: [{ name: 'bad', data: '!!!!' }],
        }),
        /Invalid attachment/,
      )
      const many = decodeAttachments({
        attachments: Array.from({ length: 6 }, (_, index) => ({
          name: `file-${index}`,
          data: Buffer.alloc(1024 * 1024).toString('base64'),
        })),
      })
      assert.equal(many.files.length, 6)
    } finally {
      runner.close()
      delete process.env.FAKE_DSH_RECORD
      delete process.env.FAKE_CODEX_RECORD_DIR
      await fixture.cleanup()
    }
  })
}

test('general Codex approval is surfaced and delivered to the runtime', async () => {
  const fixture = await createTempRoot()
  const executable = await writeExecutable({
    root: fixture.root,
    name: 'fake-approval-codex',
    source: `#!/usr/bin/env node
const readline = require('node:readline')
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (message.id === 999 && message.result) {
    console.log(JSON.stringify({method:'item/agentMessage/delta',params:{delta:'Decision: ' + message.result.decision}}))
    console.log(JSON.stringify({method:'turn/completed',params:{turn:{status:'completed'}}}))
    return
  }
  if (!message.id) return
  const reply = (result) => console.log(JSON.stringify({id:message.id,result}))
  if (message.method === 'initialize') reply({})
  else if (message.method === 'account/read') reply({account:{type:'test'}})
  else if (message.method === 'thread/start') reply({thread:{id:'approval-thread'}})
  else if (message.method === 'turn/start') { reply({turn:{id:'turn-1'}}); console.log(JSON.stringify({id:999,method:'item/commandExecution/requestApproval',params:{command:'pwd',reason:'Run pwd?'}})) }
  else reply({})
})
`,
  })
  const runner = createConversationRunner({ root: fixture.root, command: executable })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
    })
    await runner.send({ conversationId: conversation.id, message: 'Show the directory.' })
    await waitFor({
      check: async () =>
        Boolean((await runner.inspect({ conversationId: conversation.id })).approval),
      label: 'the approval',
    })
    const approval = (await runner.inspect({ conversationId: conversation.id })).approval
    assert.equal(approval?.command, 'pwd')
    await runner.respondToApproval({
      conversationId: conversation.id,
      approvalId: approval!.id,
      decision: 'decline',
    })
    await waitFor({
      check: async () =>
        (
          await runner.inspect({ conversationId: conversation.id })
        ).conversation.messages.some((message) => message.text === 'Decision: decline'),
      label: 'the approval result',
    })
    await flushActivityQueue({ root: fixture.root }).flushed
    const { project } = await resolveActivityProject({ root: fixture.root })
    const { events } = listActivityEvents({ project, agentId: conversation.id })
    const request = events.find((event) => event.type === 'approval_requested')
    const resolution = events.find((event) => event.type === 'approval_resolved')
    assert.deepEqual(request?.metadata, { kind: 'command' })
    assert.deepEqual(resolution?.metadata, { status: 'decline' })
    assert.equal(request?.reference?.id, resolution?.reference?.id)
    assert.equal(request?.sessionId, resolution?.sessionId)
    assert.doesNotMatch(JSON.stringify([request, resolution]), /pwd|Run pwd/)
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('an MCP server asking for confirmation shows as an approval the person answers', async () => {
  const fixture = await createTempRoot()
  const executable = await writeExecutable({
    root: fixture.root,
    name: 'fake-elicitation-codex',
    source: `#!/usr/bin/env node
const readline = require('node:readline')
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (message.id === 999 && (message.result || message.error)) {
    console.log(JSON.stringify({method:'item/agentMessage/delta',params:{delta:'Elicitation: ' + JSON.stringify(message.result ?? message.error)}}))
    console.log(JSON.stringify({method:'turn/completed',params:{turn:{status:'completed'}}}))
    return
  }
  if (!message.id) return
  const reply = (result) => console.log(JSON.stringify({id:message.id,result}))
  if (message.method === 'initialize') reply({})
  else if (message.method === 'account/read') reply({account:{type:'test'}})
  else if (message.method === 'thread/start') reply({thread:{id:'elicitation-thread'}})
  else if (message.method === 'turn/start') { reply({turn:{id:'turn-1'}}); console.log(JSON.stringify({id:999,method:'mcpServer/elicitation/request',params:{serverName:'Roblox Studio',threadId:'elicitation-thread',turnId:'turn-1',mode:'form',message:'Allow the assistant to edit Storm Battle?',requestedSchema:{type:'object',properties:{allow:{type:'boolean'},preset:{type:'string',enum:['balanced','permissive']}}}}})) }
  else reply({})
})
`,
  })
  const runner = createConversationRunner({ root: fixture.root, command: executable })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
    })
    await runner.send({ conversationId: conversation.id, message: 'Rename the game.' })
    await waitFor({
      check: async () =>
        Boolean((await runner.inspect({ conversationId: conversation.id })).approval),
      label: 'the MCP confirmation',
    })
    const approval = (await runner.inspect({ conversationId: conversation.id })).approval
    assert.equal(approval?.kind, 'mcp')
    assert.equal(approval?.server, 'Roblox Studio')
    assert.equal(approval?.reason, 'Allow the assistant to edit Storm Battle?')
    await runner.respondToApproval({
      conversationId: conversation.id,
      approvalId: approval!.id,
      decision: 'accept',
    })
    await waitFor({
      check: async () =>
        (
          await runner.inspect({ conversationId: conversation.id })
        ).conversation.messages.some((message) =>
          message.text.startsWith('Elicitation: '),
        ),
      label: 'the elicitation result',
    })
    const reply = (
      await runner.inspect({ conversationId: conversation.id })
    ).conversation.messages.find((message) => message.text.startsWith('Elicitation: '))
    assert.deepEqual(JSON.parse(reply!.text.slice('Elicitation: '.length)), {
      action: 'accept',
      content: { allow: true, preset: 'balanced' },
    })
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('runs a new Main conversation in the project checkout without creating a worktree', async () => {
  const fixture = await createTempRoot()
  const recordDir = join(fixture.root, 'codex-records')
  await mkdir(recordDir, { recursive: true })
  process.env.FAKE_CODEX_RECORD_DIR = recordDir
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const { execFileSync } = await import('node:child_process')
  execFileSync('git', ['init', '-q', fixture.root])
  execFileSync('git', [
    '-C',
    fixture.root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'initial',
  ])
  const runner = createConversationRunner({ root: fixture.root, command: codex })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
    })
    await runner.send({ conversationId: conversation.id, message: 'Work here.' })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'agent'),
      label: 'the reply',
    })
    const started = await readJson(join(recordDir, 'thread-start.json'))
    assert.equal(started.params.cwd, fixture.root)
    assert.equal(await realpath(started.cwd), await realpath(fixture.root))
    const worktrees = execFileSync(
      'git',
      ['-C', fixture.root, 'worktree', 'list', '--porcelain'],
      {
        encoding: 'utf8',
      },
    )
    assert.equal(
      worktrees.split('\n').filter((line) => line.startsWith('worktree ')).length,
      1,
    )
  } finally {
    runner.close()
    delete process.env.FAKE_CODEX_RECORD_DIR
    await fixture.cleanup()
  }
})

test('a conversation saved before the worktree setting keeps its isolated worktree', async () => {
  const fixture = await createTempRoot()
  const recordDir = join(fixture.root, 'codex-records')
  await mkdir(recordDir, { recursive: true })
  process.env.FAKE_CODEX_RECORD_DIR = recordDir
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const { execFileSync } = await import('node:child_process')
  execFileSync('git', ['init', '-q', fixture.root])
  execFileSync('git', [
    '-C',
    fixture.root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'initial',
  ])
  const runner = createConversationRunner({ root: fixture.root, command: codex })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
    })
    const file = join(
      projectDataDirectory({ root: fixture.root }),
      'conversations',
      `${conversation.id}.json`,
    )
    const saved = await readJson(file)
    delete saved.agentWorktree
    await writeFile(file, JSON.stringify(saved), 'utf8')
    await runner.send({
      conversationId: conversation.id,
      message: 'Continue the previous work.',
    })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'agent'),
      label: 'the reply',
    })
    const started = await readJson(join(recordDir, 'thread-start.json'))
    assert.equal(
      started.params.cwd,
      join(
        projectDataDirectory({ root: fixture.root }),
        'worktrees',
        'conversations',
        conversation.id,
      ),
    )
  } finally {
    runner.close()
    delete process.env.FAKE_CODEX_RECORD_DIR
    await fixture.cleanup()
  }
})

test('resumes an existing Codex conversation in its new isolated Git worktree', async () => {
  const fixture = await createTempRoot()
  await writeProjectConfig({
    root: fixture.root,
    source: `export default { workspaces: { agentWorktrees: true } }\n`,
  })
  const recordDir = join(fixture.root, 'codex-records')
  await mkdir(recordDir, { recursive: true })
  process.env.FAKE_CODEX_RECORD_DIR = recordDir
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const { execFileSync } = await import('node:child_process')
  execFileSync('git', ['init', '-q', fixture.root])
  execFileSync('git', [
    '-C',
    fixture.root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'initial',
  ])
  const runner = createConversationRunner({ root: fixture.root, command: codex })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
      effort: 'high',
    })
    await updateAgentConversationRuntime({
      root: fixture.root,
      id: conversation.id,
      patch: { threadId: 'legacy-thread' },
    })
    await runner.send({
      conversationId: conversation.id,
      message: 'Continue the previous work.',
    })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'agent'),
      label: 'the resumed reply',
    })
    const resumed = await readJson(join(recordDir, 'thread-resume.json'))
    const worktree = join(
      projectDataDirectory({ root: fixture.root }),
      'worktrees',
      'conversations',
      conversation.id,
    )
    assert.equal(resumed.params.threadId, 'legacy-thread')
    assert.equal(resumed.params.cwd, worktree)
    assert.equal(await realpath(resumed.cwd), await realpath(worktree))
    assert.equal(
      (await getAgentConversation({ root: fixture.root, id: conversation.id })).threadId,
      'legacy-thread',
    )
  } finally {
    runner.close()
    delete process.env.FAKE_CODEX_RECORD_DIR
    await fixture.cleanup()
  }
})

test('resumes an existing DeepSeek session from its new Git worktree', async () => {
  const fixture = await createTempRoot()
  await writeProjectConfig({
    root: fixture.root,
    source: `export default { workspaces: { agentWorktrees: true } }\n`,
  })
  const recordPath = join(fixture.root, 'dsh-record.json')
  process.env.FAKE_DSH_RECORD = recordPath
  const dsh = await writeExecutable({
    root: fixture.root,
    name: 'fake-dsh',
    source: fakeDsh,
  })
  const { execFileSync } = await import('node:child_process')
  execFileSync('git', ['init', '-q', fixture.root])
  execFileSync('git', [
    '-C',
    fixture.root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'initial',
  ])
  const runner = createConversationRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const { conversation } = await createConversationFixture({ root: fixture.root })
    await updateAgentConversationRuntime({
      root: fixture.root,
      id: conversation.id,
      patch: { dshSessionId: 'legacy-session' },
    })
    await runner.send({
      conversationId: conversation.id,
      message: 'Continue the previous work.',
    })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'agent'),
      label: 'the resumed reply',
    })
    const record = await readJson(recordPath)
    const worktree = join(
      projectDataDirectory({ root: fixture.root }),
      'worktrees',
      'conversations',
      conversation.id,
    )
    assert.equal(await realpath(record.cwd), await realpath(worktree))
    assert.equal(record.args[record.args.indexOf('--session-id') + 1], 'legacy-session')
  } finally {
    runner.close()
    delete process.env.FAKE_DSH_RECORD
    await fixture.cleanup()
  }
})

test('standalone DeepSeek exposes normalized live tool activity', async () => {
  const fixture = await createTempRoot()
  process.env.FAKE_DSH_ACTIVITY = '1'
  process.env.FAKE_DSH_HANG = '1'
  const dsh = await writeExecutable({
    root: fixture.root,
    name: 'fake-dsh',
    source: fakeDsh,
  })
  const runner = createConversationRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const { conversation } = await createConversationFixture({ root: fixture.root })
    await runner.send({ conversationId: conversation.id, message: 'Read a file' })
    await waitFor({
      label: 'tool activity',
      check: async () =>
        (await runner.inspect({ conversationId: conversation.id })).activities.length > 0,
    })
    const state = await runner.inspect({ conversationId: conversation.id })
    assert.equal(state.busy, true)
    assert.equal(state.activities[0].type, 'mcpToolCall')
    assert.equal(state.activities[0].tool, 'read')
    assert.equal(state.activities[0].status, 'completed')
    await runner.stop({ conversationId: conversation.id })
    await waitFor({
      label: 'turn to settle',
      check: async () =>
        !(await runner.inspect({ conversationId: conversation.id })).busy,
    })
  } finally {
    runner.close()
    delete process.env.FAKE_DSH_ACTIVITY
    delete process.env.FAKE_DSH_HANG
    await fixture.cleanup()
  }
})

test('standalone Codex exposes normalized live command activity', async () => {
  const fixture = await createTempRoot()
  process.env.FAKE_CODEX_ACTIVITY = '1'
  process.env.FAKE_CODEX_HANG = '1'
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const runner = createConversationRunner({ root: fixture.root, command: codex })
  try {
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
      effort: 'medium',
    })
    await runner.send({ conversationId: conversation.id, message: 'Show directory' })
    await waitFor({
      label: 'command activity',
      check: async () =>
        (await runner.inspect({ conversationId: conversation.id })).activities.length > 0,
    })
    const state = await runner.inspect({ conversationId: conversation.id })
    assert.equal(state.activities[0].type, 'commandExecution')
    assert.equal(state.activities[0].command, 'pwd')
    assert.equal(state.activities[0].status, 'completed')
    await runner.stop({ conversationId: conversation.id })
    await waitFor({
      label: 'turn to settle',
      check: async () =>
        !(await runner.inspect({ conversationId: conversation.id })).busy,
    })
  } finally {
    runner.close()
    delete process.env.FAKE_CODEX_ACTIVITY
    delete process.env.FAKE_CODEX_HANG
    await fixture.cleanup()
  }
})

test('an existing setup conversation receives support and upgrade guidance without altering its stored message', async () => {
  const fixture = await createTempRoot()
  const recordPath = join(fixture.root, 'dsh-record.json')
  process.env.FAKE_DSH_RECORD = recordPath
  const dsh = await writeExecutable({
    root: fixture.root,
    name: 'fake-dsh',
    source: fakeDsh,
  })
  const runner = createConversationRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: {
        typeId: 'task',
        title: 'Project setup',
        modelId: 'deepseek-flash',
        effort: 'high',
      },
    })
    await runner.send({
      conversationId: conversation.id,
      message: 'How do I upgrade Agent Center?',
    })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'agent'),
      label: 'setup assistant reply',
    })
    const record = await readJson(recordPath)
    assert.match(record.stdin, /You are the Agent Center Assistant/)
    assert.match(record.stdin, /Improving Agent Center/)
    assert.match(record.stdin, /upgrade Agent Center/)
    assert.match(record.stdin, /How do I upgrade Agent Center\?/)
    const saved = await getAgentConversation({ root: fixture.root, id: conversation.id })
    assert.equal(
      saved.messages.find((message) => message.role === 'user')?.text,
      'How do I upgrade Agent Center?',
    )
  } finally {
    runner.close()
    delete process.env.FAKE_DSH_RECORD
    await fixture.cleanup()
  }
})

const signedOutCodex = `#!/usr/bin/env node
const readline = require('node:readline')
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let message
  try { message = JSON.parse(line) } catch { return }
  if (message.id === undefined) return
  const reply = (result) => console.log(JSON.stringify({ id: message.id, result }))
  if (message.method === 'account/read') return reply({ account: null, requiresOpenaiAuth: true })
  reply({})
})
`

test('a signed-out setup conversation replies with provider setup steps instead of a codex login error', async () => {
  const fixture = await createTempRoot()
  const codex = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex-signed-out',
    source: signedOutCodex,
  })
  const runner = createConversationRunner({ root: fixture.root, command: codex })
  try {
    const setup = await createAgentConversation({
      root: fixture.root,
      input: {
        typeId: 'task',
        title: 'Project setup',
        modelId: 'gpt-6.1-terra',
        effort: 'medium',
      },
    })
    const result = await runner.send({
      conversationId: setup.id,
      message: 'Put the config at the root.',
    })
    assert.equal(result.delivered, false)
    const saved = await getAgentConversation({ root: fixture.root, id: setup.id })
    assert.equal(
      saved.messages.some((message) => message.role === 'error'),
      false,
    )
    assert.equal(
      saved.messages.find((message) => message.role === 'user')?.text,
      'Put the config at the root.',
    )
    const reply = [...saved.messages]
      .reverse()
      .find((message) => message.role === 'agent')
    assert.match(reply?.text ?? '', /Connect an AI provider/)
    assert.doesNotMatch(reply?.text ?? '', /codex login/)
    assert.deepEqual(
      reply?.ctas?.map((cta) => cta.action),
      ['setup-provider:choose'],
    )

    const { conversation: other } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
      effort: 'high',
    })
    await assert.rejects(
      runner.send({ conversationId: other.id, message: 'Write the notes.' }),
      (error: Error) =>
        /Open General settings/.test(error.message) && !/codex login/.test(error.message),
    )
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('captures simultaneous custom conversations and coalesces streamed Codex replies', async () => {
  const fixture = await createTempRoot()
  const command = await writeExecutable({
    root: fixture.root,
    name: 'streaming-codex',
    source: fakeCodex.replace(
      "console.log(JSON.stringify({ method: 'item/agentMessage/delta', params: { delta: 'Fake ' } }))",
      "for (let index = 0; index < 300; index++) console.log(JSON.stringify({ method: 'item/agentMessage/delta', params: { delta: 'token ' } }))",
    ),
  })
  const runner = createConversationRunner({ root: fixture.root, command })
  try {
    const first = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
    })
    const second = await createAgentConversation({
      root: fixture.root,
      input: { typeId: first.type.id },
    })
    const ids = [first.conversation.id, second.id]
    await Promise.all(
      ids.map((conversationId) =>
        runner.send({ conversationId, message: 'Test concurrent activity' }),
      ),
    )
    await waitFor({
      label: 'both streamed replies',
      check: async () =>
        (
          await Promise.all(
            ids.map(async (id) =>
              (await getAgentConversation({ root: fixture.root, id })).messages.some(
                (message) => message.role === 'agent',
              ),
            ),
          )
        ).every(Boolean),
    })
    await flushActivityQueue({ root: fixture.root }).flushed
    const { project } = await resolveActivityProject({ root: fixture.root })
    const sessions = ids.map((agentId) => {
      const { events } = listActivityEvents({ project, agentId })
      assert.deepEqual(events.map((event) => event.type).sort(), [
        'agent_response',
        'conversation_started',
        'session_completed',
        'turn_completed',
        'user_message',
      ])
      assert.ok(
        events.every(
          (event) => event.featureId === undefined && event.agentTypeId === first.type.id,
        ),
      )
      const response = events.find((event) => event.type === 'agent_response')!
      const user = events.find((event) => event.type === 'user_message')!
      assert.equal(user.sessionId, response.sessionId)
      assert.equal(response.harness, 'codex')
      assert.ok(response.provider && response.model)
      const { session } = readDevelopmentSession({
        project,
        sessionId: response.sessionId!,
      })
      assert.equal(session?.nativeSessionId, 'thread-fake')
      assert.equal(session?.client, 'agent-center')
      return response.sessionId
    })
    assert.notEqual(sessions[0], sessions[1])
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('a database failure leaves the conversation usable and capture can retry', async () => {
  const fixture = await createTempRoot()
  const command = await writeExecutable({
    root: fixture.root,
    name: 'fake-codex',
    source: fakeCodex,
  })
  const runner = createConversationRunner({ root: fixture.root, command })
  const databasePath = process.env.AGENT_CENTER_DATABASE_PATH!
  try {
    process.env.AGENT_CENTER_DATABASE_PATH = join(fixture.root, 'unavailable.sqlite')
    const { conversation } = await createConversationFixture({
      root: fixture.root,
      modelId: 'gpt-6.1-terra',
    })
    await runner.send({
      conversationId: conversation.id,
      message: 'Continue while storage is unavailable.',
    })
    await waitFor({
      label: 'reply with activity writes failing',
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'agent'),
    })
    await flushActivityQueue({ root: fixture.root }).flushed
    process.env.AGENT_CENTER_DATABASE_PATH = databasePath
    assert.equal((await reconcileActivity({ root: fixture.root })).failures, 0)
    const { project } = await resolveActivityProject({ root: fixture.root })
    const { events } = listActivityEvents({ project, agentId: conversation.id })
    assert.ok(events.some((event) => event.type === 'agent_response'))
    assert.ok(events.some((event) => event.type === 'session_completed'))
  } finally {
    process.env.AGENT_CENTER_DATABASE_PATH = databasePath
    runner.close()
    await fixture.cleanup()
  }
})
