import assert from 'node:assert/strict'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { buildBriefingNote } from '../src/core/agents/featureBriefing/buildBriefingNote/buildBriefingNote'
import {
  createClaudeProcessPool,
  type ClaudeTurnHandlers,
} from '../src/server/agents/claudeProcessPool/createClaudeProcessPool'

// Replies to each stream-json user message with its pid and the message, and
// exits when a message says "crash". "notify-first" first runs a turn nobody
// sent, as Claude Code does after a resume with a background task to report.
const fakeClaude = `#!/usr/bin/env node
const session = process.argv.includes('--resume') ? process.argv[process.argv.indexOf('--resume') + 1] : 'fresh-session'
const out = (line) => console.log(JSON.stringify({ session_id: session, ...line }))
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { uuid, message } = JSON.parse(line)
  const text = message.content
  if (text === 'crash') process.exit(7)
  if (text === 'notify-first') {
    out({ type: 'system', subtype: 'task_notification', status: 'stopped' })
    out({ type: 'command_lifecycle', command_uuid: uuid, state: 'queued' })
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'about the task' }] } })
    out({ type: 'result', subtype: 'success', result: '' })
    out({ type: 'command_lifecycle', command_uuid: uuid, state: 'started' })
    out({ type: 'result', subtype: 'other', result: 'for another message', user_message_uuids: ['someone-else'] })
    out({ type: 'result', subtype: 'success', result: process.pid + ':' + text, user_message_uuids: [uuid] })
    out({ type: 'command_lifecycle', command_uuid: uuid, state: 'completed' })
    return
  }
  console.log(JSON.stringify({ type: 'result', session_id: session, result: process.pid + ':' + text }))
})
`

const createFixture = async (): Promise<{
  command: string
  cleanup: () => Promise<void>
}> => {
  const directory = await mkdtemp(join(tmpdir(), 'claude-pool-test-'))
  const command = join(directory, 'fake-claude')
  await writeFile(command, fakeClaude, 'utf8')
  await chmod(command, 0o755)
  return { command, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

/** Sends one turn and resolves with its result line, or the exit code. */
const runTurn = async (props: {
  pool: ReturnType<typeof createClaudeProcessPool>['pool']
  command: string
  key?: string
  signature?: string
  sessionId?: string
  message: string
}): Promise<{ result?: string; exit?: number | null; reused: boolean }> => {
  let settle: (value: { result?: string; exit?: number | null }) => void = () => undefined
  const done = new Promise<{ result?: string; exit?: number | null }>((resolve) => {
    settle = resolve
  })
  const handlers: ClaudeTurnHandlers = {
    line: (line) => {
      if (line.type === 'result') settle({ result: String(line.result) })
    },
    stderr: () => undefined,
    exit: (code) => settle({ exit: code }),
    error: () => settle({ exit: null }),
  }
  const turn = await props.pool.turn({
    key: props.key ?? 'agent-1',
    signature: props.signature ?? 'v1',
    ...(props.sessionId ? { sessionId: props.sessionId } : {}),
    launch: async () => ({
      command: props.command,
      args: props.sessionId ? ['--resume', props.sessionId] : [],
      cwd: tmpdir(),
      env: process.env,
    }),
    message: props.message,
    handlers,
  })
  const outcome = await done
  turn.end()
  return { ...outcome, reused: turn.reused }
}

const pidOf = (result?: string): string => (result ?? '').split(':')[0] ?? ''

test('reuses a warm process for the next turn of the same session', async () => {
  const fixture = await createFixture()
  const { pool } = createClaudeProcessPool()
  try {
    const first = await runTurn({ pool, command: fixture.command, message: 'one' })
    // The first turn reported its session; the next turn continues it.
    const second = await runTurn({
      pool,
      command: fixture.command,
      sessionId: 'fresh-session',
      message: 'two',
    })
    assert.equal(first.reused, false)
    assert.equal(second.reused, true)
    assert.equal(pidOf(second.result), pidOf(first.result))
    assert.match(second.result ?? '', /:two$/)
  } finally {
    pool.close()
    await fixture.cleanup()
  }
})

test('ends a turn on its own result, not on a turn Claude queued ahead of it', async () => {
  const fixture = await createFixture()
  const { pool } = createClaudeProcessPool()
  try {
    const lines: Record<string, any>[] = []
    let settle: (result: string) => void = () => undefined
    const done = new Promise<string>((resolve) => {
      settle = resolve
    })
    const turn = await pool.turn({
      key: 'agent-1',
      signature: 'v1',
      launch: async () => ({
        command: fixture.command,
        args: [],
        cwd: tmpdir(),
        env: process.env,
      }),
      message: 'notify-first',
      handlers: {
        line: (line) => {
          lines.push(line)
          if (line.type === 'result') settle(String(line.result))
        },
        stderr: () => undefined,
        exit: () => settle('exited'),
        error: () => settle('errored'),
      },
    })
    assert.match(await done, /:notify-first$/)
    turn.end()
    // The queued turn's reply never reaches this turn; the session line does.
    assert.equal(
      lines.some((line) => line.type === 'assistant'),
      false,
    )
    assert.equal(
      lines.some((line) => line.subtype === 'task_notification'),
      true,
    )
  } finally {
    pool.close()
    await fixture.cleanup()
  }
})

test('starts a new process when the signature or session changes', async () => {
  const fixture = await createFixture()
  const { pool } = createClaudeProcessPool()
  try {
    const first = await runTurn({ pool, command: fixture.command, message: 'one' })
    const changedModel = await runTurn({
      pool,
      command: fixture.command,
      signature: 'v2',
      sessionId: 'fresh-session',
      message: 'two',
    })
    const otherSession = await runTurn({
      pool,
      command: fixture.command,
      signature: 'v2',
      sessionId: 'another-session',
      message: 'three',
    })
    assert.equal(changedModel.reused, false)
    assert.notEqual(pidOf(changedModel.result), pidOf(first.result))
    assert.equal(otherSession.reused, false)
    assert.notEqual(pidOf(otherSession.result), pidOf(changedModel.result))
  } finally {
    pool.close()
    await fixture.cleanup()
  }
})

test('refuses a second turn while one holds the process, and reports a crash', async () => {
  const fixture = await createFixture()
  const { pool } = createClaudeProcessPool()
  try {
    const crashed = runTurn({ pool, command: fixture.command, message: 'crash' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    await assert.rejects(
      runTurn({ pool, command: fixture.command, message: 'two' }),
      /still responding/,
    )
    assert.equal((await crashed).exit, 7)
    assert.equal(pool.busy({ key: 'agent-1' }), false)
    const next = await runTurn({ pool, command: fixture.command, message: 'after' })
    assert.equal(next.reused, false)
  } finally {
    pool.close()
    await fixture.cleanup()
  }
})

test('retires a process after it sits idle', async () => {
  const fixture = await createFixture()
  const { pool } = createClaudeProcessPool({ idleMs: 30 })
  try {
    await runTurn({ pool, command: fixture.command, message: 'one' })
    await new Promise((resolve) => setTimeout(resolve, 120))
    const next = await runTurn({
      pool,
      command: fixture.command,
      sessionId: 'fresh-session',
      message: 'two',
    })
    assert.equal(next.reused, false)
  } finally {
    pool.close()
    await fixture.cleanup()
  }
})

test('sends the briefing on the first message and again only when it changes', () => {
  const first = buildBriefingNote({ briefing: 'Plan version: a' }).note
  assert.match(first, /^<feature-briefing>\nCurrent feature briefing/)
  assert.match(first, /Plan version: a\n<\/feature-briefing>$/)
  assert.equal(
    buildBriefingNote({ briefing: 'Plan version: a', lastSent: 'Plan version: a' }).note,
    '',
  )
  assert.match(
    buildBriefingNote({ briefing: 'Plan version: b', lastSent: 'Plan version: a' }).note,
    /The feature changed since your last message/,
  )
  assert.equal(buildBriefingNote({ briefing: '  ' }).note, '')
})
