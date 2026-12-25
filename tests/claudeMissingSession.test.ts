import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
  updateAgentConversationRuntime,
} from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { connectClaudeProvider } from '../src/core/agents/agentModelSettings/agentModelSettings'
import { clearClaudeAuthStatusCache } from '../src/core/agents/claudeAccounts/claudeAccounts'
import {
  freshSessionMessage,
  isMissingClaudeSessionError,
} from '../src/server/agents/claudeStream/missingClaudeSession/missingClaudeSession'
import { createConversationRunner } from '../src/server/agents/conversationRunner/conversationRunner'

// A stand-in Claude Code CLI. Resuming any session fails the way the real CLI
// does when the session belongs to another account: the error on stderr, an
// error result, exit 1. FAKE_CLAUDE_ALWAYS_MISSING makes fresh sessions fail too.
const fakeClaude = `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: true, email: 'dev@example.com' }))
  process.exit(0)
}
const resume = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : null
const emit = (value) => console.log(JSON.stringify(value))
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return
  const record = process.env.FAKE_CLAUDE_RECORD
  const runs = fs.existsSync(record) ? JSON.parse(fs.readFileSync(record, 'utf8')) : []
  runs.push({ resume, input: JSON.parse(line).message.content })
  fs.writeFileSync(record, JSON.stringify(runs))
  if (resume || process.env.FAKE_CLAUDE_ALWAYS_MISSING === '1') {
    const id = resume ?? 'new-session'
    const message = 'No conversation found with session ID: ' + id
    process.stderr.write(message + '\\n')
    emit({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: id, errors: [message] })
    process.exit(1)
  }
  emit({ type: 'system', subtype: 'init', session_id: 'new-session' })
  emit({ type: 'assistant', session_id: 'new-session', message: { content: [{ type: 'text', text: 'Fresh reply.' }] } })
  emit({ type: 'result', subtype: 'success', is_error: false, result: 'Fresh reply.', session_id: 'new-session' })
})
`

const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), 'claude-missing-session-test-'))
  const command = join(root, 'fake-claude')
  await writeFile(command, fakeClaude, 'utf8')
  await chmod(command, 0o755)
  const previous = {
    command: process.env.AC_CLAUDE_COMMAND,
    accounts: process.env.AGENT_CENTER_CLAUDE_ACCOUNTS,
  }
  process.env.AC_CLAUDE_COMMAND = command
  process.env.AGENT_CENTER_CLAUDE_ACCOUNTS = join(root, 'claude-accounts')
  const record = join(root, 'claude-record.json')
  process.env.FAKE_CLAUDE_RECORD = record
  clearClaudeAuthStatusCache()
  await connectClaudeProvider({ root, account: 'project' })
  const conversation = await createAgentConversation({
    root,
    input: {
      typeId: 'task',
      title: 'Old chat',
      modelId: 'claude-sonnet-5-5',
      effort: 'high',
    },
  })
  await appendAgentConversationMessages({
    root,
    id: conversation.id,
    messages: [
      { role: 'user', text: 'Add Discord to the accounts list.' },
      { role: 'agent', text: 'Added Discord with a settings button.' },
      { role: 'error', text: 'An old failure.' },
    ],
  })
  await updateAgentConversationRuntime({
    root,
    id: conversation.id,
    patch: { dshSessionId: 'claude:old-session' },
  })
  const runner = createConversationRunner({ root })
  const settled = async (): Promise<void> => {
    const deadline = Date.now() + 8000
    while (Date.now() < deadline) {
      const saved = await getAgentConversation({ root, id: conversation.id })
      const last = saved.messages.at(-1)
      if (last && last.role !== 'user' && last.text !== 'An old failure.') {
        if (!(await runner.inspect({ conversationId: conversation.id })).busy) return
      }
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
    throw new Error('Timed out waiting for the turn to settle.')
  }
  return {
    root,
    conversation,
    runner,
    settled,
    runs: async () =>
      JSON.parse(await readFile(record, 'utf8')) as {
        resume: string | null
        input: string
      }[],
    cleanup: async () => {
      runner.close()
      if (previous.command === undefined) delete process.env.AC_CLAUDE_COMMAND
      else process.env.AC_CLAUDE_COMMAND = previous.command
      if (previous.accounts === undefined) delete process.env.AGENT_CENTER_CLAUDE_ACCOUNTS
      else process.env.AGENT_CENTER_CLAUDE_ACCOUNTS = previous.accounts
      delete process.env.FAKE_CLAUDE_RECORD
      delete process.env.FAKE_CLAUDE_ALWAYS_MISSING
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('recognizes the missing-session error and builds a fresh-session message', () => {
  assert.equal(
    isMissingClaudeSessionError('No conversation found with session ID: 6e26f8c2'),
    true,
  )
  assert.equal(isMissingClaudeSessionError('Claude Code exited with code 1.'), false)
  assert.equal(isMissingClaudeSessionError(undefined), false)
  assert.equal(freshSessionMessage({ messages: [], message: 'Hi.' }), 'Hi.')
  const message = freshSessionMessage({
    messages: [
      { role: 'user', text: 'First question.' },
      { role: 'error', text: 'Boom.' },
      { role: 'agent', text: 'First answer.' },
    ],
    message: 'Next question.',
  })
  assert.match(message, /User: First question\.\n\nAssistant: First answer\./)
  assert.doesNotMatch(message, /Boom/)
  assert.ok(message.endsWith('Next question.'))
  const long = freshSessionMessage({
    messages: Array.from({ length: 60 }, (_, index) => ({
      role: 'user' as const,
      text: `Message ${index}`,
    })),
    message: 'Now.',
  })
  assert.match(long, /\(20 earlier messages omitted\)/)
  assert.match(long, /Message 59/)
  assert.doesNotMatch(long, /Message 19\n/)
})

test('a session Claude cannot resume is cleared and the turn reruns fresh with the thread as context', async () => {
  const fixture = await setup()
  try {
    await fixture.runner.send({
      conversationId: fixture.conversation.id,
      message: 'Now add a channel picker.',
    })
    await fixture.settled()
    const runs = await fixture.runs()
    assert.equal(runs.length, 2)
    assert.equal(runs[0]!.resume, 'old-session')
    assert.equal(runs[0]!.input, 'Now add a channel picker.')
    assert.equal(runs[1]!.resume, null)
    assert.match(runs[1]!.input, /User: Add Discord to the accounts list\./)
    assert.match(runs[1]!.input, /Assistant: Added Discord with a settings button\./)
    assert.doesNotMatch(runs[1]!.input, /An old failure/)
    assert.ok(runs[1]!.input.endsWith('Now add a channel picker.'))

    const saved = await getAgentConversation({
      root: fixture.root,
      id: fixture.conversation.id,
    })
    assert.equal(saved.dshSessionId, 'claude:new-session')
    assert.equal(saved.messages.at(-1)?.role, 'agent')
    assert.equal(saved.messages.at(-1)?.text, 'Fresh reply.')
    assert.equal(
      saved.messages.filter((message) => message.role === 'error').length,
      1,
      'only the earlier failure is an error row',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('the fresh retry runs once; a second missing session is reported', async () => {
  const fixture = await setup()
  process.env.FAKE_CLAUDE_ALWAYS_MISSING = '1'
  try {
    await fixture.runner.send({ conversationId: fixture.conversation.id, message: 'Go.' })
    await fixture.settled()
    assert.equal((await fixture.runs()).length, 2)
    const saved = await getAgentConversation({
      root: fixture.root,
      id: fixture.conversation.id,
    })
    assert.equal(saved.messages.at(-1)?.role, 'error')
    assert.match(saved.messages.at(-1)?.text ?? '', /No conversation found/)
  } finally {
    await fixture.cleanup()
  }
})
