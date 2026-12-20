import { flushActivityQueue } from '../src/core/activity/activityQueue/activityQueue'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { listActivityEvents } from '../src/core/activity/activityStorage/activityStorage'
import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import {
  connectClaudeProvider,
  listAgentModelSettings,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import {
  clearClaudeAuthStatusCache,
  isClaudeSignInFailure,
  resolveClaudeCommand,
} from '../src/core/agents/claudeAccounts/claudeAccounts'
import {
  claudeTurnArgs,
  resumableSessionId,
  storedClaudeSessionId,
  translateClaudeLine,
} from '../src/server/agents/claudeStream/claudeStream'
import { createConversationRunner } from '../src/server/agents/conversationRunner/conversationRunner'

// A stand-in Claude Code CLI: `auth status --json` reads FAKE_CLAUDE_SIGNED_IN,
// and a `-p` process records its arguments and each message it receives, then
// streams a reply to each.
const fakeClaude = `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: process.env.FAKE_CLAUDE_SIGNED_IN === '1', email: 'dev@example.com' }))
  process.exit(0)
}
const session = 'session-1'
const emit = (value) => console.log(JSON.stringify(value))
const reply = (input) => {
  const record = process.env.FAKE_CLAUDE_RECORD
  if (record) {
    const runs = fs.existsSync(record) ? JSON.parse(fs.readFileSync(record, 'utf8')) : []
    const promptFile = args[args.indexOf('--append-system-prompt-file') + 1]
    runs.push({ args, input, pid: process.pid, cwd: process.cwd(), prompt: fs.readFileSync(promptFile, 'utf8'), configDir: process.env.CLAUDE_CONFIG_DIR ?? null })
    fs.writeFileSync(record, JSON.stringify(runs))
  }
  emit({ type: 'system', subtype: 'init', session_id: session })
  emit({ type: 'assistant', session_id: session, message: { content: [{ type: 'tool_use', id: 'tool-1', name: 'Bash', input: { command: 'pwd' } }] } })
  emit({ type: 'user', session_id: session, message: { content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: '/repo' }] } })
  emit({ type: 'assistant', session_id: session, message: { content: [{ type: 'text', text: 'Claude reply.' }] } })
  emit({ type: 'result', subtype: 'success', is_error: false, result: 'Claude reply.', session_id: session })
}
if (args.includes('--input-format')) {
  // A long-lived process: one stream-json user message per turn, replying to each.
  require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return
    reply(JSON.parse(line).message.content)
  })
} else {
  let input = ''
  process.stdin.on('data', (chunk) => { input += chunk })
  process.stdin.on('end', () => reply(input))
}
`

const createFixture = async (): Promise<{
  root: string
  record: string
  cleanup: () => Promise<void>
}> => {
  const root = await mkdtemp(join(tmpdir(), 'claude-provider-test-'))
  const command = join(root, 'fake-claude')
  await writeFile(command, fakeClaude, 'utf8')
  await chmod(command, 0o755)
  const previous = {
    command: process.env.AC_CLAUDE_COMMAND,
    accounts: process.env.AGENT_CENTER_CLAUDE_ACCOUNTS,
  }
  process.env.AC_CLAUDE_COMMAND = command
  process.env.AGENT_CENTER_CLAUDE_ACCOUNTS = join(root, 'claude-accounts')
  process.env.FAKE_CLAUDE_SIGNED_IN = '1'
  const record = join(root, 'claude-record.json')
  process.env.FAKE_CLAUDE_RECORD = record
  return {
    root,
    record,
    cleanup: async () => {
      if (previous.command === undefined) delete process.env.AC_CLAUDE_COMMAND
      else process.env.AC_CLAUDE_COMMAND = previous.command
      if (previous.accounts === undefined) delete process.env.AGENT_CENTER_CLAUDE_ACCOUNTS
      else process.env.AGENT_CENTER_CLAUDE_ACCOUNTS = previous.accounts
      delete process.env.FAKE_CLAUDE_SIGNED_IN
      delete process.env.FAKE_CLAUDE_RECORD
      await rm(root, { recursive: true, force: true })
    },
  }
}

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

test('translates Claude Code stream-json into per-turn events', () => {
  const state = { text: '' }
  assert.deepEqual(
    translateClaudeLine({
      line: { type: 'system', subtype: 'init', session_id: 'abc' },
      state,
    }),
    [
      { type: 'session', sessionId: 'abc' },
      { type: 'status', phase: 'step_start' },
    ],
  )
  assert.deepEqual(
    translateClaudeLine({
      line: {
        type: 'assistant',
        message: {
          content: [
            { type: 'thinking', thinking: 'Planning.' },
            { type: 'tool_use', id: 't1', name: 'Read', input: { path: 'a' } },
            { type: 'text', text: 'Done.' },
          ],
        },
      },
      state,
    }),
    [
      { type: 'thinking', text: 'Planning.' },
      { type: 'tool_call', callId: 't1', tool: 'Read', input: { path: 'a' } },
      { type: 'text', text: 'Done.' },
    ],
  )
  assert.deepEqual(
    translateClaudeLine({
      line: {
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 't1', content: 'boom', is_error: true },
          ],
        },
      },
      state,
    }),
    [{ type: 'tool_result', callId: 't1', status: 'error', error: 'boom' }],
  )
  assert.deepEqual(
    translateClaudeLine({
      line: { type: 'result', subtype: 'success', is_error: false, result: '' },
      state,
    }),
    [{ type: 'final', text: 'Done.', reason: { kind: 'completed' } }],
  )
  // A signed-out run reports success with is_error set.
  const [failure] = translateClaudeLine({
    line: {
      type: 'result',
      subtype: 'success',
      is_error: true,
      result: 'Not logged in · Please run /login',
    },
    state,
  })
  assert.equal(failure?.reason?.kind, 'error')
  assert.equal(failure?.text, 'Done.')
  assert.equal(isClaudeSignInFailure(failure?.reason?.error?.message ?? ''), true)
  // A failed result whose only text repeats the error does not echo it as reply text.
  const [duplicateFailure] = translateClaudeLine({
    line: {
      type: 'result',
      subtype: 'success',
      is_error: true,
      result: "You've hit your 5-hour limit",
    },
    state: { text: "You've hit your 5-hour limit" },
  })
  assert.equal(duplicateFailure?.text, '')
})

test('keeps Claude and DeepSeek sessions apart and builds headless arguments', () => {
  const stored = storedClaudeSessionId('abc')
  assert.equal(resumableSessionId({ runtime: 'claude', stored }), 'abc')
  assert.equal(resumableSessionId({ runtime: 'dsh', stored }), undefined)
  assert.equal(
    resumableSessionId({ runtime: 'claude', stored: 'dsh-session' }),
    undefined,
  )
  assert.equal(
    resumableSessionId({ runtime: 'dsh', stored: 'dsh-session' }),
    'dsh-session',
  )
  const args = claudeTurnArgs({
    model: 'claude-sonnet-5-5',
    effort: 'high',
    systemPromptFile: '/tmp/system.md',
    sessionId: 'abc',
    addDirs: ['/features/f'],
  })
  assert.deepEqual(args.slice(0, 4), [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
  ])
  assert.ok(args.includes('--dangerously-skip-permissions'))
  assert.deepEqual(args.slice(-4), ['--add-dir', '/features/f', '--resume', 'abc'])
  assert.ok(
    claudeTurnArgs({ model: 'm', effort: 'low', systemPromptFile: 'f', readOnly: true })
      .join(' ')
      .includes('--permission-mode plan'),
  )
})

test('connects Claude to a settings file written before Claude existed', async () => {
  const fixture = await createFixture()
  try {
    await mkdir(join(fixture.root, '.agent-center'), { recursive: true })
    const legacy = await listAgentModelSettings({ root: fixture.root })
    await writeFile(
      join(fixture.root, '.agent-center', 'agent-models.json'),
      JSON.stringify({
        schemaVersion: 1,
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'high',
        codexAccountId: null,
        configuredProviders: [],
        providerDefaults: {},
        typeDefaults: {},
        models: [
          {
            id: 'deepseek-flash',
            label: 'DeepSeek-V4.1 Flash',
            shortName: 'Flash',
            description: '',
            provider: 'deepseek',
            providerName: 'DeepSeek',
            model: 'deepseek-flash',
            runtime: 'dsh',
            auth: { type: 'api-key', envKey: 'DEEPSEEK_API_KEY' },
            command: null,
            apiKey: null,
            efforts: ['low', 'high', 'max'],
            defaultEffort: 'high',
            enabled: true,
          },
        ],
      }),
    )
    assert.equal(legacy.configuredProviders.length, 0)
    const view = await connectClaudeProvider({ root: fixture.root, account: 'project' })
    assert.deepEqual(view.configuredProviders, ['Claude'])
    assert.equal(view.claudeAccount, 'project')
    assert.equal(view.defaultModelId, 'claude-opus-5-5')
    const claude = view.models.filter((model) => model.runtime === 'claude')
    assert.deepEqual(
      claude.map((model) => model.id),
      ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    )
    assert.ok(claude.every((model) => model.ready && model.signedIn === true))
  } finally {
    await fixture.cleanup()
  }
})

test('keeps one Claude process across turns and resumes the session after a restart', async () => {
  const fixture = await createFixture()
  const runner = createConversationRunner({ root: fixture.root })
  try {
    await connectClaudeProvider({ root: fixture.root, account: 'project' })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: {
        typeId: 'task',
        title: 'Claude task',
        modelId: 'claude-sonnet-5-5',
        effort: 'high',
      },
    })
    const agentReplies = async (count: number): Promise<boolean> =>
      (
        await getAgentConversation({ root: fixture.root, id: conversation.id })
      ).messages.filter((message) => message.role === 'agent').length >= count
    await runner.send({ conversationId: conversation.id, message: 'Check the repo.' })
    await waitFor({ check: () => agentReplies(1), label: 'the first Claude reply' })
    await waitFor({
      check: async () =>
        !(await runner.inspect({ conversationId: conversation.id })).busy,
      label: 'the first turn to settle',
    })
    await runner.send({ conversationId: conversation.id, message: 'Continue.' })
    await waitFor({ check: () => agentReplies(2), label: 'the second Claude reply' })

    const runs = JSON.parse(await readFile(fixture.record, 'utf8'))
    assert.equal(runs.length, 2)
    const [first, second] = runs
    assert.equal(first.input, 'Check the repo.')
    assert.equal(second.input, 'Continue.')
    // The second turn went to the same warm process, not a new `--resume` spawn.
    assert.equal(second.pid, first.pid)
    assert.ok(first.args.includes('--input-format'))
    assert.deepEqual(
      first.args.slice(first.args.indexOf('--model'), first.args.indexOf('--model') + 4),
      ['--model', 'claude-sonnet-5-5', '--effort', 'high'],
    )
    assert.equal(first.args.includes('--resume'), false)
    // A new runner has no warm process, so it starts one that resumes the session.
    runner.close()
    const restarted = createConversationRunner({ root: fixture.root })
    try {
      await restarted.send({ conversationId: conversation.id, message: 'Again.' })
      await waitFor({ check: () => agentReplies(3), label: 'the reply after a restart' })
    } finally {
      restarted.close()
    }
    const third = JSON.parse(await readFile(fixture.record, 'utf8'))[2]
    assert.notEqual(third.pid, first.pid)
    assert.deepEqual(third.args.slice(-2), ['--resume', 'session-1'])
    assert.ok(first.prompt.length > 0)
    assert.match(first.configDir ?? '', /claude-accounts/)

    const saved = await getAgentConversation({ root: fixture.root, id: conversation.id })
    assert.equal(saved.dshSessionId, 'claude:session-1')
    await flushActivityQueue({ root: fixture.root }).flushed
    const { project } = await resolveActivityProject({ root: fixture.root })
    const { events } = listActivityEvents({ project, agentId: conversation.id })
    const replies = events.filter((event) => event.type === 'agent_response')
    assert.equal(replies.length, 3)
    assert.ok(
      replies.every(
        (event) => event.harness === 'claude' && event.nativeSessionId === 'session-1',
      ),
    )
    assert.equal(new Set(replies.map((event) => event.sessionId)).size, 3)

    assert.equal(
      saved.messages.filter((message) => message.role === 'agent').at(-1)?.text,
      'Claude reply.',
    )
    assert.equal(
      saved.messages.some((message) => message.role === 'error'),
      false,
    )
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('a signed-out Claude setup conversation replies with provider setup steps', async () => {
  const fixture = await createFixture()
  const runner = createConversationRunner({ root: fixture.root })
  try {
    await connectClaudeProvider({ root: fixture.root, account: 'project' })
    process.env.FAKE_CLAUDE_SIGNED_IN = '0'
    const setup = await createAgentConversation({
      root: fixture.root,
      input: {
        typeId: 'task',
        title: 'Project setup',
        modelId: 'claude-sonnet-5-5',
        effort: 'medium',
      },
    })
    clearClaudeAuthStatusCache()
    const result = await runner.send({ conversationId: setup.id, message: 'Hello' })
    assert.equal(result.delivered, false)
    const saved = await getAgentConversation({ root: fixture.root, id: setup.id })
    const reply = [...saved.messages]
      .reverse()
      .find((message) => message.role === 'agent')
    assert.match(reply?.text ?? '', /Connect an AI provider/)
    assert.doesNotMatch(reply?.text ?? '', /\/login/)
    assert.equal(
      saved.messages.some((message) => message.role === 'error'),
      false,
    )
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('reads Claude subscription usage from the get_usage control request', async () => {
  const { readClaudeUsage, claudeUsageWindows } =
    await import('../src/core/agents/claudeAccounts/claudeUsage')
  const root = await mkdtemp(join(tmpdir(), 'claude-usage-test-'))
  try {
    const command = join(root, 'fake-claude-usage')
    await writeFile(
      command,
      `#!/usr/bin/env node
const readline = require('node:readline')
if (!process.argv.includes('--no-session-persistence')) process.exit(3)
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (message.type !== 'control_request' || message.request.subtype !== 'get_usage') return
  console.log(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's' }))
  console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: {
    rate_limits_available: true,
    rate_limits: {
      five_hour: { utilization: 12.5, resets_at: '2026-11-24T20:00:00Z' },
      seven_day: { utilization: 140, resets_at: null },
    },
  } } }))
})
`,
      'utf8',
    )
    await chmod(command, 0o755)
    const windows = await readClaudeUsage({ command, cwd: root, env: process.env })
    assert.deepEqual(windows, [
      {
        minutes: 300,
        usedPercent: 12.5,
        resetsAt: Date.parse('2026-11-24T20:00:00Z') / 1000,
      },
      { minutes: 10080, usedPercent: 100, resetsAt: null },
    ])
    assert.throws(
      () => claudeUsageWindows({ rate_limits_available: false, rate_limits: null }),
      /not available for this account/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the newest installed Claude Code CLI runs agents', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-center-claude-home-'))
  const previous = process.env.AC_CLAUDE_COMMAND
  delete process.env.AC_CLAUDE_COMMAND
  try {
    const versions = join(home, '.local', 'share', 'claude', 'versions')
    await mkdir(versions, { recursive: true })
    await mkdir(join(home, '.local', 'bin'), { recursive: true })
    await writeFile(join(versions, '2.1.179'), '')
    const local = join(home, '.local', 'bin', 'claude')
    await symlink(join(versions, '2.1.179'), local)
    assert.equal(resolveClaudeCommand({ home }), local)

    const desktopBuild = (version: string): string =>
      join(
        home,
        'Library',
        'Application Support',
        'Claude',
        'claude-code',
        version,
        'build',
      )
    const bundled = (version: string): string =>
      join(desktopBuild(version), 'claude.app', 'Contents', 'MacOS', 'claude')
    for (const version of ['2.1.100', '2.1.331']) {
      await mkdir(join(desktopBuild(version), 'claude.app', 'Contents', 'MacOS'), {
        recursive: true,
      })
      await writeFile(bundled(version), '')
      await writeFile(join(desktopBuild(version), '.verified'), '')
    }
    // An unverified newer copy is still downloading; skip it.
    await mkdir(join(desktopBuild('2.1.400'), 'claude.app', 'Contents', 'MacOS'), {
      recursive: true,
    })
    await writeFile(bundled('2.1.400'), '')
    assert.equal(resolveClaudeCommand({ home }), bundled('2.1.331'))
    assert.equal(
      resolveClaudeCommand({ home, override: '/custom/claude' }),
      '/custom/claude',
    )
  } finally {
    if (previous === undefined) delete process.env.AC_CLAUDE_COMMAND
    else process.env.AC_CLAUDE_COMMAND = previous
    await rm(home, { recursive: true, force: true })
  }
})

test('preserves Claude responses sent before hitting a rate limit error', async () => {
  const fixture = await createFixture()
  const rateLimitCommand = join(fixture.root, 'fake-claude-limit')
  await writeFile(
    rateLimitCommand,
    `#!/usr/bin/env node
const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: true, email: 'dev@example.com' }))
  process.exit(0)
}
const emit = (value) => console.log(JSON.stringify(value))
const limitMessage = "You've hit your 5-hour limit · resets 5:20pm (America/Toronto)"
const reply = () => {
  emit({ type: 'system', subtype: 'init', session_id: 'session-limit' })
  emit({ type: 'assistant', session_id: 'session-limit', message: { content: [{ type: 'text', text: 'Auditing the mobile pages.' }] } })
  emit({ type: 'assistant', session_id: 'session-limit', message: { content: [{ type: 'text', text: 'Dashboard: nav overlaps on 375px.' }] } })
  emit({ type: 'assistant', session_id: 'session-limit', message: { content: [{ type: 'text', text: limitMessage }] } })
  emit({ type: 'result', subtype: 'success', is_error: true, result: limitMessage, session_id: 'session-limit' })
}
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim()) reply()
})
`,
    'utf8',
  )
  await chmod(rateLimitCommand, 0o755)
  process.env.AC_CLAUDE_COMMAND = rateLimitCommand
  clearClaudeAuthStatusCache()
  const runner = createConversationRunner({ root: fixture.root })
  try {
    await connectClaudeProvider({ root: fixture.root, account: 'project' })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: {
        typeId: 'task',
        modelId: 'claude-sonnet-4-6',
        effort: 'medium',
        title: 'Audit mobile UI',
      },
    })
    await runner.send({ conversationId: conversation.id, message: 'Audit each page' })
    await waitFor({
      check: async () =>
        (
          await getAgentConversation({ root: fixture.root, id: conversation.id })
        ).messages.some((message) => message.role === 'error'),
      label: 'the rate limit error',
    })
    const current = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.deepEqual(
      current.messages.map((message) => ({ role: message.role, text: message.text })),
      [
        { role: 'user', text: 'Audit each page' },
        {
          role: 'agent',
          text: 'Auditing the mobile pages.\n\nDashboard: nav overlaps on 375px.',
        },
        {
          role: 'error',
          text: "You've hit your 5-hour limit · resets 5:20pm (America/Toronto)",
        },
      ],
    )
    assert.equal(
      current.lastError,
      "You've hit your 5-hour limit · resets 5:20pm (America/Toronto)",
    )
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})
