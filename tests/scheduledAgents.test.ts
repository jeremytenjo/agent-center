import assert from 'node:assert/strict'
import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'

import { createTempRepository } from './helpers/fixtures'

const hostToken = 'test-host-token-scheduled-0123456789'
process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN = hostToken
const { agentCenterApiPlugin } = await import('../src/server/agentCenterApi')
const { createAgentConversation, getAgentConversation, setAgentConversationSubject } =
  await import('../src/core/agents/agentConversations/agentConversations')
const { projectDataDirectory } =
  await import('../src/core/storage/projectDataDirectory/projectDataDirectory')
const { builtInAgentTypes } =
  await import('../src/core/agents/agentTypes/builtInAgentTypes/builtInAgentTypes')
const { conversationInstructions } =
  await import('../src/server/agents/conversationInstructions/conversationInstructions')
const { planScheduledAgent } =
  await import('../src/modules/scheduledAgents/core/scheduledAgentSchedule/scheduledAgentSchedule')
const {
  claimDueScheduledRuns,
  peekScheduledAgents,
  readScheduledAgentView,
  setScheduledAgentPaused,
} =
  await import('../src/modules/scheduledAgents/core/scheduledAgentActions/scheduledAgentActions')
const { SCHEDULED_AGENT_TYPE_ID } =
  await import('../src/modules/scheduledAgents/core/scheduledAgentType/scheduledAgentType')
const { resolveScheduledAgentsDirectory, scheduledAgentMemoryFolder } =
  await import('../src/modules/scheduledAgents/core/scheduledAgentPaths/scheduledAgentPaths')
const { startScheduledRun } =
  await import('../src/modules/scheduledAgents/server/startScheduledRun/startScheduledRun')
const { scheduledAgentSource } =
  await import('../desktop/scheduler/scheduledAgentSource/scheduledAgentSource')
const { isPhoneApiRequestAllowed } =
  await import('../src/modules/phoneAccess/core/phoneApiAccess/phoneApiAccess')

type Runner = Parameters<typeof startScheduledRun>[0]['conversationRunner']

const empty = { schemaVersion: 1 as const, agents: {}, runs: [] }
const daily = { title: 'Every day at 9:00', cron: '0 9 * * *' }

/** Writes the tracked schedule.json as if the agent wrote it at `writtenAt`. */
async function writeSchedule(props: {
  root: string
  id: string
  writtenAt: Date
  schedule?: unknown
}): Promise<void> {
  const { absolute } = await resolveScheduledAgentsDirectory(props)
  const folder = join(absolute, props.id)
  await mkdir(folder, { recursive: true })
  const file = join(folder, 'schedule.json')
  await writeFile(file, JSON.stringify(props.schedule ?? daily))
  await utimes(file, props.writtenAt, props.writtenAt)
}

/** Links a setup conversation to the agent it made: its subject names the agent. */
async function writeSetupLink(props: {
  root: string
  conversationId: string
  name: string
}) {
  await setAgentConversationSubject({
    root: props.root,
    id: props.conversationId,
    subject: { kind: 'scheduled', agentId: props.name, purpose: 'setup' },
  })
}

/** The committed `paused` flag in an agent's schedule.json. */
async function readPaused(props: {
  root: string
  id: string
}): Promise<boolean | undefined> {
  const { absolute } = await resolveScheduledAgentsDirectory(props)
  const schedule = JSON.parse(
    await readFile(join(absolute, props.id, 'schedule.json'), 'utf8'),
  ) as { paused?: boolean }
  return schedule.paused
}

const recordingRunner = () => {
  const sent: { conversationId: string; message: string }[] = []
  const runner = {
    send: async (args: { conversationId: string; message: string }) => {
      sent.push(args)
    },
  } as unknown as Runner
  return { sent, runner }
}

test('Scheduled is a built-in type whose instructions name its tracked folder', async () => {
  const fixture = await createTempRepository()
  try {
    const root = fixture.root
    const type = builtInAgentTypes().find((item) => item.id === SCHEDULED_AGENT_TYPE_ID)
    assert.equal(type?.name, 'Scheduled')
    assert.match(type?.systemPrompt ?? '', /how often it should run/)
    assert.match(type?.systemPrompt ?? '', /Commit only the tracked folder/)
    const setup = await createAgentConversation({
      root,
      input: { typeId: SCHEDULED_AGENT_TYPE_ID, title: 'Deps check' },
    })
    assert.equal(setup.agentWorktree, false)
    const { relative } = await resolveScheduledAgentsDirectory({ root })
    const before = await conversationInstructions({ ...setup, root })
    assert.match(before, /sets up a new Scheduled agent/)
    assert.ok(before.includes(`${relative}/<name>/`))

    await writeSetupLink({ root, conversationId: setup.id, name: 'deps-check' })
    const linked = await getAgentConversation({ root, id: setup.id })
    const after = await conversationInstructions({ ...linked, root })
    assert.match(after, /set up the Scheduled agent `deps-check`/)
    assert.ok(after.includes(`${relative}/deps-check`))
    assert.ok(
      after.includes(scheduledAgentMemoryFolder({ root, id: 'deps-check' }).folder),
    )

    const runPrompt = await conversationInstructions({
      root,
      typeId: SCHEDULED_AGENT_TYPE_ID,
      typeName: 'Scheduled',
      systemPrompt: setup.systemPrompt,
      id: 'run-1',
      subject: { kind: 'scheduled', agentId: 'deps-check', purpose: 'run' },
    })
    assert.match(runPrompt, /scheduled run of the Scheduled agent `deps-check`/)
  } finally {
    await fixture.cleanup()
  }
})

test('the tracked folder sits beside agent-center.config.ts, memory stays local', async () => {
  const fixture = await createTempRepository()
  try {
    const { relative } = await resolveScheduledAgentsDirectory({ root: fixture.root })
    assert.match(relative, /(^|\/)scheduled-agents$/)
    assert.ok(!relative.includes('.agent-center'))
    assert.ok(
      scheduledAgentMemoryFolder({ root: fixture.root, id: 'x' }).folder.startsWith(
        join(projectDataDirectory({ root: fixture.root }), 'scheduled-agents'),
      ),
    )
  } finally {
    await fixture.cleanup()
  }
})

test('planScheduledAgent fires within the catch-up window and skips older runs', () => {
  const base = {
    id: 'a1',
    schedule: daily,
    writtenAt: new Date(2027, 2, 10, 8, 0).toISOString(),
  }
  const at = (hour: number, day = 10) => new Date(2027, 2, day, hour, 0)
  assert.equal(planScheduledAgent({ ...base, state: empty, now: at(8, 10) }).step, null)
  const due = planScheduledAgent({ ...base, state: empty, now: at(10) }).step
  assert.equal(due?.kind, 'fire')
  assert.equal(due?.dueAt, at(9).toISOString())
  // More than 12 hours late: skipped, not caught up.
  const late = planScheduledAgent({ ...base, state: empty, now: at(22) }).step
  assert.equal(late?.kind, 'skip')
  const ran = { ...empty, agents: { a1: { lastRunAt: at(9).toISOString() } } }
  assert.equal(planScheduledAgent({ ...base, state: ran, now: at(10) }).step, null)
  // A pause is committed in the agent's schedule.json.
  const paused = { ...base, schedule: { ...daily, paused: true } }
  assert.equal(planScheduledAgent({ ...paused, state: empty, now: at(10) }).step, null)
})

test('claiming and pausing a tracked schedule', async () => {
  const fixture = await createTempRepository()
  try {
    const root = fixture.root
    const now = new Date()
    const id = 'every-minute'
    assert.equal((await readScheduledAgentView({ root, id, now })).state, 'waiting')

    await writeSchedule({
      root,
      id,
      writtenAt: now,
      schedule: { title: 'x', cron: 'bad' },
    })
    const invalid = await readScheduledAgentView({ root, id, now })
    assert.equal(invalid.state, 'invalid')
    assert.match(invalid.problem ?? '', /cron/)

    const twoHoursAgo = new Date(now.getTime() - 2 * 3_600_000)
    await writeSchedule({
      root,
      id,
      writtenAt: twoHoursAgo,
      schedule: { title: 'Every minute', cron: '* * * * *' },
    })
    const on = await readScheduledAgentView({ root, id, now })
    assert.equal(on.state, 'on')
    assert.match(on.folder, /scheduled-agents\/every-minute$/)
    assert.ok(on.nextAt)

    const peek = await peekScheduledAgents({ directories: [root], now })
    assert.deepEqual(peek.due, [root])
    const claimed = await claimDueScheduledRuns({ root, now })
    assert.deepEqual(
      claimed.runs.map((run) => run.id),
      [id],
    )
    assert.equal((await claimDueScheduledRuns({ root, now })).runs.length, 0)

    await setScheduledAgentPaused({ root, id, paused: true })
    assert.equal((await readScheduledAgentView({ root, id, now })).state, 'paused')
    const later = new Date(now.getTime() + 5 * 60_000)
    assert.equal(
      (await peekScheduledAgents({ directories: [root], now: later })).active,
      false,
    )
    assert.equal((await claimDueScheduledRuns({ root, now: later })).runs.length, 0)
    await setScheduledAgentPaused({ root, id, paused: false, now: later })
    // Resuming never catches up the runs missed while paused.
    assert.equal((await claimDueScheduledRuns({ root, now: later })).runs.length, 0)
  } finally {
    await fixture.cleanup()
  }
})

test('a run starts a Scheduled conversation without a setup conversation', async () => {
  const fixture = await createTempRepository()
  try {
    const root = fixture.root
    // As on another Mac: the tracked folder came from git, no setup chat here.
    await writeSchedule({ root, id: 'deps-check', writtenAt: new Date() })
    const { sent, runner } = recordingRunner()
    const { conversationId } = await startScheduledRun({
      root,
      id: 'deps-check',
      schedule: daily,
      conversationRunner: runner,
      now: new Date(),
    })
    const run = await getAgentConversation({ root, id: conversationId })
    assert.deepEqual(run.subject, {
      kind: 'scheduled',
      agentId: 'deps-check',
      purpose: 'run',
    })
    assert.equal(run.agentWorktree, false)
    assert.match(run.title ?? '', /^Deps check · /)
    assert.equal(sent.length, 1)
    assert.ok(
      sent[0]!.message.includes(
        scheduledAgentMemoryFolder({ root, id: 'deps-check' }).folder,
      ),
    )
    const view = await readScheduledAgentView({ root, id: 'deps-check' })
    assert.equal(view.runs[0]?.conversationId, conversationId)
  } finally {
    await fixture.cleanup()
  }
})

const call = async (props: {
  url: string
  method?: string
  body?: unknown
  headers?: Record<string, string>
}) => {
  const response = await fetch(props.url, {
    method: props.method ?? (props.body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', ...props.headers },
    ...(props.body === undefined ? {} : { body: JSON.stringify(props.body) }),
  })
  // oxlint-disable-next-line typescript/no-explicit-any
  return { status: response.status, body: (await response.json()) as any }
}

test('Scheduled agent API: setup link, view, pause, and host-only scheduled runs', async () => {
  const fixture = await createTempRepository()
  const server = await createServer({
    configFile: false,
    root: fixture.root,
    plugins: [agentCenterApiPlugin({ root: fixture.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  await server.listen()
  try {
    const address = server.httpServer?.address()
    if (!address || typeof address === 'string') throw new Error('No port.')
    const base = `http://127.0.0.1:${address.port}/api/scheduled-agents`
    const root = fixture.root
    const setup = await createAgentConversation({
      root,
      input: { typeId: SCHEDULED_AGENT_TYPE_ID },
    })
    const task = await createAgentConversation({ root, input: { typeId: 'task' } })

    assert.deepEqual((await call({ url: `${base}/setups/${setup.id}` })).body, {
      agentId: null,
    })
    await writeSetupLink({ root, conversationId: setup.id, name: 'deps-check' })
    await writeSetupLink({ root, conversationId: task.id, name: 'deps-check' })
    assert.deepEqual((await call({ url: `${base}/setups/${setup.id}` })).body, {
      agentId: 'deps-check',
    })
    // Only a Scheduled setup conversation links to an agent.
    assert.deepEqual((await call({ url: `${base}/setups/${task.id}` })).body, {
      agentId: null,
    })

    const waiting = await call({ url: `${base}/deps-check` })
    assert.equal(waiting.status, 200)
    assert.equal(waiting.body.state, 'waiting')
    assert.ok((await call({ url: `${base}/deps-check/run`, body: {} })).status >= 400)
    const early = await call({ url: `${base}/deps-check/paused`, body: { paused: true } })
    assert.ok(early.status >= 400)

    // The Scheduled tab lists agents once they wrote schedule.json.
    assert.deepEqual((await call({ url: base })).body, { agents: [] })
    await writeSchedule({ root, id: 'deps-check', writtenAt: new Date() })
    await writeSchedule({ root, id: 'broken', writtenAt: new Date(), schedule: {} })
    const listed = await call({ url: base })
    assert.deepEqual(
      listed.body.agents.map((agent: { id: string; state: string }) => [
        agent.id,
        agent.state,
      ]),
      [
        ['broken', 'invalid'],
        ['deps-check', 'on'],
      ],
    )
    assert.deepEqual((await call({ url: `${base}/deps-check/task` })).body, {
      task: null,
    })
    const { absolute } = await resolveScheduledAgentsDirectory({ root })
    await writeFile(join(absolute, 'deps-check', 'TASK.md'), '# Check dependencies\n')
    assert.deepEqual((await call({ url: `${base}/deps-check/task` })).body, {
      task: '# Check dependencies\n',
    })
    assert.ok((await call({ url: `${base}/missing/task` })).status >= 400)
    const paused = await call({
      url: `${base}/deps-check/paused`,
      body: { paused: true },
    })
    assert.equal(paused.status, 200)
    assert.equal((await call({ url: `${base}/deps-check` })).body.state, 'paused')
    assert.equal(await readPaused({ root, id: 'deps-check' }), true)

    assert.ok((await call({ url: `${base}/scheduled-runs`, body: {} })).status >= 400)
    const fired = await call({
      url: `${base}/scheduled-runs`,
      body: {},
      headers: { 'x-agent-center-host': hostToken },
    })
    assert.equal(fired.status, 200)
    assert.deepEqual(fired.body, { runs: [] })

    // A run belongs to the agent its subject names.
    const run = await createAgentConversation({
      root,
      input: {
        typeId: SCHEDULED_AGENT_TYPE_ID,
        subject: { kind: 'scheduled', agentId: 'deps-check', purpose: 'run' },
      },
    })
    assert.deepEqual((await call({ url: `${base}/setups/${run.id}` })).body, {
      agentId: 'deps-check',
    })
    // Not a git repository here, so there is nothing to commit.
    const deleted = await call({ url: `${base}/deps-check`, method: 'DELETE' })
    assert.equal(deleted.status, 200)
    assert.deepEqual(deleted.body, { committed: false })
    assert.equal((await call({ url: `${base}/deps-check` })).body.state, 'waiting')
    const missing = await call({ url: `${base}/deps-check`, method: 'DELETE' })
    assert.ok(missing.status >= 400)
  } finally {
    await server.close()
    await fixture.cleanup()
  }
})

test('the scheduler source fires each due project and phones cannot', async () => {
  const errors: string[] = []
  const calls: string[] = []
  const source = scheduledAgentSource({
    projects: () => [
      { path: '/one', available: true },
      { path: '/gone', available: false },
    ],
    peek: async (props) => {
      assert.deepEqual(props.directories, ['/one'])
      return { due: ['/one'], active: true, next: { at: '2027-03-10T09:00:00.000Z' } }
    },
  })
  const peek = await source.peek({ now: new Date() })
  assert.deepEqual(peek.due, ['/one'])
  assert.equal(peek.next?.label, 'Scheduled agent')
  await source.fire({
    directory: '/one',
    server: { url: 'http://server', hostToken: 'secret' },
    fetch: (async (url: string) => {
      calls.push(url)
      return new Response(JSON.stringify({ runs: [{ agentId: 'a1', error: 'boom' }] }), {
        status: 200,
      })
    }) as typeof fetch,
    reportError: (error) => errors.push(String(error)),
  })
  assert.deepEqual(calls, ['http://server/api/scheduled-agents/scheduled-runs'])
  assert.match(errors[0] ?? '', /a1 in \/one: boom/)
  assert.equal(
    isPhoneApiRequestAllowed({
      method: 'POST',
      pathname: '/api/scheduled-agents/scheduled-runs',
    }).allowed,
    false,
  )
  assert.equal(
    isPhoneApiRequestAllowed({ method: 'GET', pathname: '/api/scheduled-agents/a1' })
      .allowed,
    true,
  )
})

test('deleting a Scheduled agent commits only its folder and stops its runs', async () => {
  const { execFileSync } = await import('node:child_process')
  const { deleteScheduledAgent } =
    await import('../src/modules/scheduledAgents/core/deleteScheduledAgent/deleteScheduledAgent')
  const fixture = await createTempRepository()
  const root = fixture.root
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      env: Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
      ),
    })
  try {
    git('init', '-q')
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.com')
    git('config', 'commit.gpgsign', 'false')
    const writtenAt = new Date('2026-12-01T00:00:00.000Z')
    await writeSchedule({ root, id: 'deps-check', writtenAt })
    await writeSchedule({ root, id: 'other-job', writtenAt })
    const { folder: memory } = scheduledAgentMemoryFolder({ root, id: 'deps-check' })
    await mkdir(memory, { recursive: true })
    await writeFile(join(memory, 'memory.md'), 'notes')
    git('add', '-A')
    git('commit', '-q', '-m', 'init')
    await setScheduledAgentPaused({ root, id: 'deps-check', paused: true })
    // Something else the person staged must not ride along.
    await writeFile(join(root, 'staged.txt'), 'mine')
    git('add', 'staged.txt')

    const result = await deleteScheduledAgent({ root, id: 'deps-check' })
    assert.deepEqual(result, { committed: true })
    assert.equal(
      git('log', '-1', '--format=%s').trim(),
      'chore(scheduled): remove deps-check',
    )
    assert.deepEqual(git('show', '--name-only', '--format=', 'HEAD').trim().split('\n'), [
      'scheduled-agents/deps-check/schedule.json',
    ])
    assert.equal(git('diff', '--cached', '--name-only').trim(), 'staged.txt')
    assert.equal(
      (await readScheduledAgentView({ root, id: 'deps-check' })).state,
      'waiting',
    )
    assert.equal((await readScheduledAgentView({ root, id: 'other-job' })).state, 'on')
    await assert.rejects(readFile(join(memory, 'memory.md')))
    const { runs } = await claimDueScheduledRuns({
      root,
      // The cron is in local time.
      now: new Date(2026, 11, 2, 9, 0),
    })
    assert.deepEqual(
      runs.map((run) => run.id),
      ['other-job'],
    )
  } finally {
    await fixture.cleanup()
  }
})
