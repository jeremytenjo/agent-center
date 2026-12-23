import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
import { createAgentType } from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import { createConversationRuntimeSupervisor } from '../src/server/agents/runtimeRecovery/supervisor'
import { createTempRepository } from './helpers/fixtures'

const fakeCodex = `#!/usr/bin/env node
const fs = require('node:fs')
const readline = require('node:readline')
const thread = { id: 'changes-thread', turns: [] }
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (!message.id) return
  const reply = (result) => console.log(JSON.stringify({ id: message.id, result }))
  if (message.method === 'initialize') reply({})
  else if (message.method === 'account/read') reply({ account: { type: 'test' }, requiresOpenaiAuth: false })
  else if (message.method === 'thread/start' || message.method === 'thread/resume') reply({ thread })
  else if (message.method === 'thread/read') reply({ thread })
  else if (message.method === 'turn/start') {
    fs.writeFileSync('turn-change.txt', 'created during the turn\\n')
    reply({ turn: { id: 'turn-1' } })
    console.log(JSON.stringify({ method: 'item/agentMessage/delta', params: { delta: 'Changed a file.' } }))
    setTimeout(() => {
      console.log(JSON.stringify({ method: 'turn/completed', params: { turn: { status: 'completed' } } }))
    }, 200)
  }
})
`

const waitFor = async (check: () => Promise<boolean>): Promise<void> => {
  const deadline = Date.now() + 12_000
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Timed out waiting for the Codex turn.')
}

test('a Codex conversation stores its turn changes on the final message', async () => {
  const fixture = await createTempRepository()
  const root = await mkdtemp(join(tmpdir(), 'agent-center-codex-changes-'))
  const executable = join(root, 'fake-codex-changes')
  await writeFile(executable, fakeCodex)
  await chmod(executable, 0o755)
  const priorKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
  const runtime = createConversationRuntimeSupervisor({
    root: fixture.root,
    command: executable,
  })
  try {
    const git = (args: string[]) =>
      execFileSync('git', args, { cwd: fixture.root, encoding: 'utf8' })
    git(['init'])
    git(['config', 'user.email', 'agent@example.com'])
    git(['config', 'user.name', 'Agent'])
    await writeFile(join(fixture.root, '.gitignore'), '.agent-center/\n')
    git(['add', '-A'])
    git(['commit', '-m', 'initial'])
    const { type } = await createAgentType({
      root: fixture.root,
      input: {
        name: 'Changes',
        description: 'Changes test',
        systemPrompt: 'Help.',
        defaultModelId: 'gpt-6.1-terra',
        defaultEffort: 'high',
      },
    })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id, title: 'Changes', modelId: 'gpt-6.1-terra' },
    })
    await runtime.send({ conversationId: conversation.id, message: 'Do work' })
    await waitFor(async () => {
      const state = await runtime.inspect({ conversationId: conversation.id })
      return (
        !state.busy && state.conversation.messages.some((item) => item.role === 'agent')
      )
    })
    const state = await runtime.inspect({ conversationId: conversation.id })
    // The final message keeps the turn's changes, so the card survives later
    // turns and reloads, and the live activity list no longer repeats it.
    const reply = state.conversation.messages.find((item) => item.role === 'agent')
    assert.ok(reply?.changes?.some((change) => change.path === 'turn-change.txt'))
    assert.equal(
      state.activities.filter(
        (item) => item.kind === 'activity' && item.type === 'fileChange',
      ).length,
      0,
    )
  } finally {
    runtime.close()
    if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = priorKey
    await rm(root, { recursive: true, force: true })
    await fixture.cleanup()
  }
})
