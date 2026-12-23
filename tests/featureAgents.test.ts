import assert from 'node:assert/strict'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import {
  createFeatureAgent,
  deleteFeatureAgent,
  listFeatureAgents,
  renameFeatureAgent,
  setActiveFeatureAgent,
} from '../src/core/agents/featureAgents/featureAgents'
import {
  setFeatureAgentEffort,
  setFeatureAgentModel,
} from '../src/core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import {
  mutateFeatureState,
  readFeatureState,
} from '../src/core/repositories/stateRepository/stateRepository'
import {
  importProviderModel,
  setDefaultAgentEffort,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import { createAgentRunner } from '../src/server/agents/agentRunner/agentRunner'
import { featureWorktreePath } from '../src/core/features/featureWorktrees/featureWorktrees'

import { createTempRepository, writeProjectConfig } from './helpers/fixtures'

const initGitRepository = async (root: string): Promise<void> => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const run = promisify(execFile)
  await run('git', ['-C', root, 'init', '-q'])
  await run('git', ['-C', root, 'config', 'user.email', 'tests@example.com'])
  await run('git', ['-C', root, 'config', 'user.name', 'Agent Center Tests'])
  await run('git', ['-C', root, 'add', '-A'])
  await run('git', ['-C', root, 'commit', '-qm', 'fixture'])
}

const fakeCodex = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const readline = require('node:readline')
let thread = ''
let history = { id: '', turns: [] }
const save = () => fs.writeFileSync(path.join(process.cwd(), thread + '.json'), JSON.stringify(history))
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (!message.id) return
  const reply = (result) => console.log(JSON.stringify({ id: message.id, result }))
  if (message.method === 'initialize') reply({})
  else if (message.method === 'account/read') reply({ account: { type: 'test' }, requiresOpenaiAuth: true })
  else if (message.method === 'thread/start') { thread = randomUUID(); history = { id: thread, turns: [] }; if (process.env.FAKE_CODEX_CWD) fs.writeFileSync(process.env.FAKE_CODEX_CWD, String(message.params.cwd ?? '')); if (process.env.FAKE_CODEX_THREAD) fs.writeFileSync(process.env.FAKE_CODEX_THREAD, JSON.stringify(message.params)); save(); reply({ thread: history }) }
  else if (message.method === 'thread/resume') { thread = message.params.threadId; history = JSON.parse(fs.readFileSync(path.join(process.cwd(), thread + '.json'))); reply({ thread: history }) }
  else if (message.method === 'thread/read') reply({ thread: history })
  else if (message.method === 'turn/start') {
    history.turns.push({ id: randomUUID(), items: [{ id: randomUUID(), type: 'userMessage', content: message.params.input }] })
    save()
    reply({ turn: { id: 'turn-1' } })
    console.log(JSON.stringify({ method: 'turn/completed', params: { turn: { status: 'completed' } } }))
  }
})
`

const fakeApprovalCodex = `#!/usr/bin/env node
const fs = require('node:fs')
const readline = require('node:readline')
let thread = ''
const history = { id: '', turns: [] }
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (message.id !== undefined && message.method) {
    const reply = (result) => console.log(JSON.stringify({ id: message.id, result }))
    if (message.method === 'initialize') reply({})
    else if (message.method === 'account/read') reply({ account: { type: 'test' }, requiresOpenaiAuth: true })
    else if (message.method === 'thread/start') { thread = 'approval-thread'; history.id = thread; reply({ thread: history }) }
    else if (message.method === 'thread/resume') { thread = message.params.threadId; reply({ thread: history }) }
    else if (message.method === 'thread/read') reply({ thread: history })
    else if (message.method === 'turn/start') {
      reply({ turn: { id: 'turn-1' } })
      console.log(JSON.stringify({ id: 900, method: 'item/commandExecution/requestApproval', params: { threadId: thread, turnId: 'turn-1', itemId: 'item-1', command: 'rm -rf .build DerivedData', cwd: process.cwd(), reason: 'Check the size of the build folders', startedAtMs: Date.now() } }))
    } else if (message.method === 'turn/interrupt') {
      if (message.params.threadId !== thread || message.params.turnId !== 'turn-1') {
        console.log(JSON.stringify({ id: message.id, error: { message: 'Invalid or missing turnId' } }))
        return
      }
      fs.writeFileSync('turn-interrupt.json', JSON.stringify(message.params))
      console.log(JSON.stringify({ method: 'turn/completed', params: { turn: { id: 'turn-1', status: 'interrupted' } } }))
      reply({})
    }
    return
  }
  if (message.id === 900 && message.result) console.log(JSON.stringify({ method: 'turn/completed', params: { turn: { status: 'completed' } } }))
})
`

const waitFor = async (props: { check: () => Promise<boolean> }): Promise<void> => {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('Timed out waiting for the conversation.')
}

const fakeDsh = `#!/usr/bin/env node
const fs = require('node:fs')
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => { input += chunk })
process.stdin.on('end', () => {
  if (process.env.FAKE_DSH_INPUT) fs.writeFileSync(process.env.FAKE_DSH_INPUT, input)
  console.log(JSON.stringify({ type: 'session', sessionId: 'handoff-session' }))
  setTimeout(() => console.log(JSON.stringify({ type: 'final', sessionId: 'handoff-session', reason: { kind: 'completed' }, text: 'DSH response' })), 20)
})
`

test('migrates the legacy feature conversation into the first agent', async () => {
  const fixture = await createTempRepository()
  try {
    await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => ({
        state: {
          ...state,
          featureAgentThreadId: 'legacy-thread',
          featureAgentModel: 'gpt-5.6-luna',
          featureAgentMessages: [
            {
              id: 'legacy-message',
              role: 'user',
              text: 'Legacy hello',
              createdAt: new Date().toISOString(),
            },
          ],
        },
        result: null,
      }),
    })
    const view = await listFeatureAgents({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(view.agents.length, 1)
    assert.equal(view.activeAgentId, 'agent-1')
    assert.equal(view.agents[0].id, 'agent-1')
    assert.equal(view.agents[0].modelId, 'gpt-5.6-luna')
    assert.equal(view.agents[0].threadId, 'legacy-thread')
    assert.ok(view.agents[0].startedAt)
    const state = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(state.state.featureAgents, undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('generates an agent name from its goal', async () => {
  const fixture = await createTempRepository()
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { goal: 'Build account notification controls' },
    })
    const agent = created.agents.find(
      (candidate) => candidate.goal === 'Build account notification controls',
    )
    assert.ok(agent)
    assert.equal(agent.name, 'Build account notification controls')
    assert.equal(created.activeAgentId, agent.id)
  } finally {
    await fixture.cleanup()
  }
})

test('stores reasoning effort per agent and defaults to medium', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
    })
    await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Effort agent', modelId: 'gpt-6.1-terra' },
    })
    const listed = await listFeatureAgents({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.ok(listed.agents.every((agent) => agent.reasoningEffort === 'medium'))
    const changed = await setFeatureAgentEffort({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: listed.activeAgentId,
      effort: 'high',
    })
    assert.equal(
      changed.agents.find((agent) => agent.id === listed.activeAgentId)?.reasoningEffort,
      'high',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('uses the global default effort for new agents', async () => {
  const fixture = await createTempRepository()
  try {
    await setDefaultAgentEffort({ root: fixture.root, effort: 'high' })
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'High effort agent', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find(
      (candidate) => candidate.name === 'High effort agent',
    )
    assert.ok(agent)
    assert.equal(agent.reasoningEffort, 'high')
  } finally {
    await fixture.cleanup()
  }
})

test('creates, renames, switches models, and deletes feature agents', async () => {
  const fixture = await createTempRepository()
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Planner', modelId: 'gpt-6.1-terra' },
    })
    const planner = created.agents.find((agent) => agent.name === 'Planner')
    assert.ok(planner)
    assert.equal(created.activeAgentId, planner.id)
    assert.equal(created.agents.length, 2)
    const renamed = await renameFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: planner.id,
      name: 'Planner two',
    })
    assert.equal(
      renamed.agents.find((agent) => agent.id === planner.id)?.name,
      'Planner two',
    )
    const modeled = await setFeatureAgentModel({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: planner.id,
      modelId: 'deepseek-flash',
    })
    assert.equal(
      modeled.agents.find((agent) => agent.id === planner.id)?.modelId,
      'deepseek-flash',
    )
    const activated = await setActiveFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: 'agent-1',
    })
    assert.equal(activated.activeAgentId, 'agent-1')
    const deleted = await deleteFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: planner.id,
    })
    assert.equal(deleted.agents.length, 1)
    assert.equal(deleted.activeAgentId, 'agent-1')
    const emptied = await deleteFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: 'agent-1',
    })
    assert.equal(emptied.agents.length, 0)
    assert.equal(emptied.activeAgentId, '')
  } finally {
    await fixture.cleanup()
  }
})

test('names a new agent from its first user message', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(executable, fakeCodex)
  await chmod(executable, 0o755)
  const runner = createAgentRunner({ root: fixture.root, command: executable })
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'New agent', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'New agent')
    assert.ok(agent)
    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
      message: 'Implement account notification settings',
    })
    const listed = await listFeatureAgents({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const named = listed.agents.find((candidate) => candidate.id === agent.id)
    assert.equal(named?.name, 'Implement account notification settings')
    assert.equal(named?.goal, 'Implement account notification settings')
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('surfaces a codex approval and answers it', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-approval-codex')
  await writeFile(executable, fakeApprovalCodex)
  await chmod(executable, 0o755)
  const runner = createAgentRunner({ root: fixture.root, command: executable })
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Approvals', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Approvals')
    assert.ok(agent)
    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
      message: 'Check the build folders',
    })
    await waitFor({
      check: async () =>
        Boolean(
          (
            await runner.inspectFeature({
              featureId: fixture.featureId,
              agentId: agent.id,
            })
          ).approval,
        ),
    })
    const pending = await runner.inspectFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    assert.equal(pending.approval?.kind, 'command')
    assert.equal(pending.approval?.command, 'rm -rf .build DerivedData')
    assert.equal(pending.approval?.title, 'Check the size of the build folders')
    assert.ok(pending.approval?.id)
    await runner.respondToApproval({
      featureId: fixture.featureId,
      agentId: agent.id,
      approvalId: pending.approval!.id,
      decision: 'accept',
    })
    await waitFor({
      check: async () => {
        const current = await runner.inspectFeature({
          featureId: fixture.featureId,
          agentId: agent.id,
        })
        return current.approval === null && current.busy === false
      },
    })

    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
      message: 'Check again',
    })
    assert.deepEqual(
      await runner.stopAgent({ featureId: fixture.featureId, agentId: agent.id }),
      {
        stopped: true,
      },
    )
    assert.deepEqual(
      JSON.parse(await readFile(join(fixture.root, 'turn-interrupt.json'), 'utf8')),
      {
        threadId: 'approval-thread',
        turnId: 'turn-1',
      },
    )
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('runs a new feature agent in the shared feature workspace', async () => {
  const fixture = await createTempRepository()
  await initGitRepository(fixture.root)
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(executable, fakeCodex)
  await chmod(executable, 0o755)
  const cwdFile = join(fixture.root, 'fake-codex-cwd.txt')
  const threadFile = join(fixture.root, 'fake-codex-thread.json')
  process.env.FAKE_CODEX_CWD = cwdFile
  process.env.FAKE_CODEX_THREAD = threadFile
  const runner = createAgentRunner({ root: fixture.root, command: executable })
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Isolated agent', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Isolated agent')
    assert.ok(agent)
    await writeProjectConfig({
      root: fixture.root,
      source: `export default { workspaces: { agentWorktrees: true } }\n`,
    })
    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
      message: 'Work in isolation',
    })
    const expected = featureWorktreePath({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal((await readFile(cwdFile, 'utf8')).trim(), expected)
    const threadStart = JSON.parse(await readFile(threadFile, 'utf8')) as {
      developerInstructions?: string
    }
    assert.match(
      threadStart.developerInstructions ?? '',
      /Sample Feature" \(sample-feature\)/,
    )
    assert.match(
      threadStart.developerInstructions ?? '',
      /Users complete the workflow successfully\./,
    )
    assert.match(threadStart.developerInstructions ?? '', /"Isolated agent"/)
    assert.equal((threadStart as { approvalPolicy?: string }).approvalPolicy, 'never')
    const listed = await listFeatureAgents({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(
      listed.agents.find((candidate) => candidate.id === agent.id)?.worktreeBranch,
      undefined,
    )
  } finally {
    delete process.env.FAKE_CODEX_CWD
    delete process.env.FAKE_CODEX_THREAD
    runner.close()
    await fixture.cleanup()
  }
})

test('keeps conversations isolated per agent and launches tasks with the active agent', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(executable, fakeCodex)
  await chmod(executable, 0o755)
  let runner = createAgentRunner({ root: fixture.root, command: executable })
  try {
    const view = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Second', modelId: 'gpt-6.1-terra' },
    })
    const second = view.agents.find((agent) => agent.name === 'Second')
    assert.ok(second)
    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: 'agent-1',
      message: 'First agent message',
    })
    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: second.id,
      message: 'Second agent message',
    })
    const firstConversation = await runner.inspectFeature({
      featureId: fixture.featureId,
      agentId: 'agent-1',
    })
    const secondConversation = await runner.inspectFeature({
      featureId: fixture.featureId,
      agentId: second.id,
    })
    assert.notEqual(firstConversation.run.threadId, secondConversation.run.threadId)
    assert.match(JSON.stringify(firstConversation.history), /First agent message/)
    assert.doesNotMatch(JSON.stringify(firstConversation.history), /Second agent message/)
    assert.match(JSON.stringify(secondConversation.history), /Second agent message/)
    assert.doesNotMatch(JSON.stringify(secondConversation.history), /First agent message/)
    await setActiveFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: second.id,
    })
    runner.close()
    await new Promise((resolve) => setTimeout(resolve, 100))
    runner = createAgentRunner({ root: fixture.root, command: executable })
    const launched = await runner.launch({ featureId: fixture.featureId, taskId: 'T-01' })
    assert.equal(launched.run.agentId, second.id)
    assert.equal(launched.run.threadId, secondConversation.run.threadId)
  } finally {
    runner.close()
    await new Promise((resolve) => setTimeout(resolve, 150))
    await fixture.cleanup()
  }
})

test('changes the model and hands the conversation off to the new model', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(executable, fakeCodex)
  await chmod(executable, 0o755)
  const runner = createAgentRunner({ root: fixture.root, command: executable })
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Swap', modelId: 'gpt-5.6-luna' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Swap')
    assert.ok(agent)
    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
      message: 'Start the conversation',
    })
    const before = await runner.inspectFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    assert.ok(before.run.threadId)
    assert.match(JSON.stringify(before.history), /Start the conversation/)
    const changed = await runner.setModel({
      featureId: fixture.featureId,
      agentId: agent.id,
      modelId: 'gpt-6.1-terra',
    })
    assert.equal(changed.model, 'gpt-6.1-terra')
    assert.equal(changed.handedOff, true)
    const listed = await listFeatureAgents({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const handedOff = listed.agents.find((candidate) => candidate.id === agent.id)
    assert.equal(handedOff?.modelId, 'gpt-6.1-terra')
    assert.equal(handedOff?.threadId, undefined)
    const state = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const stored = state.state.featureAgents?.find(
      (candidate) => candidate.id === agent.id,
    )
    assert.ok(
      stored?.messages?.some((message) =>
        message.text.includes('Start the conversation'),
      ),
    )
    const after = await runner.inspectFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    assert.equal(after.model, 'gpt-6.1-terra')
    assert.notEqual(after.run.threadId, before.run.threadId)
    assert.match(JSON.stringify(after.history), /Start the conversation/)
  } finally {
    runner.close()
    await new Promise((resolve) => setTimeout(resolve, 150))
    await fixture.cleanup()
  }
})

test('hands a Codex conversation to DeepSeek and back with the transcript', async () => {
  const fixture = await createTempRepository()
  const codex = join(fixture.root, 'fake-codex')
  const dsh = join(fixture.root, 'fake-dsh')
  const dshInput = join(fixture.root, 'dsh-input.txt')
  await writeFile(codex, fakeCodex)
  await writeFile(dsh, fakeDsh)
  await chmod(codex, 0o755)
  await chmod(dsh, 0o755)
  const previousKey = process.env.DEEPSEEK_API_KEY
  const previousInput = process.env.FAKE_DSH_INPUT
  process.env.DEEPSEEK_API_KEY = 'test-key'
  process.env.FAKE_DSH_INPUT = dshInput
  const runner = createAgentRunner({
    root: fixture.root,
    command: codex,
    dshCommand: dsh,
  })
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Cross', modelId: 'gpt-5.6-luna' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Cross')
    assert.ok(agent)
    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
      message: 'Codex start',
    })
    const toDsh = await runner.setModel({
      featureId: fixture.featureId,
      agentId: agent.id,
      modelId: 'deepseek-flash',
    })
    assert.equal(toDsh.handedOff, true)
    const dshConversation = await runner.inspectFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    assert.equal(dshConversation.model, 'deepseek-flash')
    assert.match(JSON.stringify(dshConversation.history), /Codex start/)
    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
      message: 'DSH continue',
    })
    await waitFor({
      check: async () => {
        const conversation = await runner.inspectFeature({
          featureId: fixture.featureId,
          agentId: agent.id,
        })
        return (
          !conversation.busy &&
          Boolean(
            conversation.history?.turns?.some((turn: { items: { text?: string }[] }) =>
              turn.items.some((item) => item.text === 'DSH response'),
            ),
          )
        )
      },
    })
    const dshPrompt = await readFile(dshInput, 'utf8')
    assert.match(dshPrompt, /Codex start/)
    assert.match(dshPrompt, /DSH continue/)
    const toCodex = await runner.setModel({
      featureId: fixture.featureId,
      agentId: agent.id,
      modelId: 'gpt-6.1-terra',
    })
    assert.equal(toCodex.handedOff, true)
    const codexConversation = await runner.inspectFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    assert.equal(codexConversation.model, 'gpt-6.1-terra')
    assert.match(JSON.stringify(codexConversation.history), /Codex start/)
    assert.match(JSON.stringify(codexConversation.history), /DSH continue/)
  } finally {
    runner.close()
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previousKey
    if (previousInput === undefined) delete process.env.FAKE_DSH_INPUT
    else process.env.FAKE_DSH_INPUT = previousInput
    await new Promise((resolve) => setTimeout(resolve, 150))
    await fixture.cleanup()
  }
})
