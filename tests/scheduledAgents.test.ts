import assert from 'node:assert/strict'
import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'

import { createTempRepository } from './helpers/fixtures'

const hostToken = 'test-host-token-scheduled-0123456789'
process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN = hostToken
const { agentCenterApiPlugin } = await import('../src/server/agentCenterApi')
const { createAgentConversation, getAgentConversation } =
  await import('../src/core/agents/agentConversations/agentConversations')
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
  removeScheduledAgentSchedule,
  setScheduledAgentPaused,
} =
  await import('../src/modules/scheduledAgents/core/scheduledAgentActions/scheduledAgentActions')
const { readScheduledAgentState } =
  await import('../src/modules/scheduledAgents/core/scheduledAgentState/scheduledAgentState')
const { SCHEDULED_AGENT_TYPE_ID } =
  await import('../src/modules/scheduledAgents/core/scheduledAgentType/scheduledAgentType')
const { scheduledAgentFolder } =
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

/** Writes schedule.json as if the agent wrote it at `writtenAt`. */
async function writeSchedule(props: {
  root: string
  id: string
  writtenAt: Date
  schedule?: unknown
}): Promise<void> {
  const { folder } = scheduledAgentFolder(props)
  await mkdir(folder, { recursive: true })
  const file = join(folder, 'schedule.json')
  await writeFile(file, JSON.stringify(props.schedule ?? daily))
  await utimes(file, props.writtenAt, props.writtenAt)
}

async function scheduledConversation(root: string) {
  return createAgentConversation({
    root,
    input: { typeId: SCHEDULED_AGENT_TYPE_ID, title: 'Morning standup' },
  })
}

test('Scheduled is a built-in type whose conversations name their folder', async () => {
  const fixture = await createTempRepository()
  try {
    const type = builtInAgentTypes().find((item) => item.id === SCHEDULED_AGENT_TYPE_ID)
    assert.equal(type?.name, 'Scheduled')
    assert.match(type?.systemPrompt ?? '', /how often it should run/)
    const setup = await scheduledConversation(fixture.root)
    assert.equal(setup.agentWorktree, false)
    const { folder } = scheduledAgentFolder({ root: fixture.root, id: setup.id })
    const setupPrompt = await conversationInstructions({ ...setup, root: fixture.root })
    assert.match(setupPrompt, /sets up a Scheduled agent/)
    assert.ok(setupPrompt.includes(folder))
    const runPrompt = await conversationInstructions({
      root: fixture.root,
      typeId: SCHEDULED_AGENT_TYPE_ID,
      typeName: 'Scheduled',
      systemPrompt: setup.systemPrompt,
      id: 'run-1',
      subject: { kind: 'scheduled', agentId: setup.id, purpose: 'run' },
    })
    assert.match(runPrompt, /is a scheduled run/)
    assert.ok(runPrompt.includes(folder))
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
  const paused = { ...empty, agents: { a1: { paused: true } } }
  assert.equal(planScheduledAgent({ ...base, state: paused, now: at(10) }).step, null)
})

test('claiming, pausing and removing a schedule', async () => {
  const fixture = await createTempRepository()
  try {
    const root = fixture.root
    const now = new Date()
    const setup = await scheduledConversation(root)
    const id = setup.id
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
    const everyMinute = { title: 'Every minute', cron: '* * * * *' }
    await writeSchedule({ root, id, writtenAt: twoHoursAgo, schedule: everyMinute })
    const on = await readScheduledAgentView({ root, id, now })
    assert.equal(on.state, 'on')
    assert.ok(on.nextAt)

    const peek = await peekScheduledAgents({ directories: [root], now })
    assert.deepEqual(peek.due, [root])
    assert.equal(peek.active, true)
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

    await removeScheduledAgentSchedule({ root, id })
    assert.equal((await readScheduledAgentView({ root, id, now })).state, 'waiting')
    const { state } = await readScheduledAgentState({ root })
    assert.equal(state.agents[id], undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('a run starts a Scheduled conversation in the project and is recorded', async () => {
  const fixture = await createTempRepository()
  try {
    const root = fixture.root
    const setup = await scheduledConversation(root)
    const sent: { conversationId: string; message: string }[] = []
    const runner = {
      send: async (args: { conversationId: string; message: string }) => {
        sent.push(args)
      },
    } as unknown as Runner
    const now = new Date()
    const { conversationId } = await startScheduledRun({
      root,
      id: setup.id,
      schedule: daily,
      conversationRunner: runner,
      now,
    })
    const run = await getAgentConversation({ root, id: conversationId })
    assert.deepEqual(run.subject, {
      kind: 'scheduled',
      agentId: setup.id,
      purpose: 'run',
    })
    assert.equal(run.agentWorktree, false)
    assert.match(run.title ?? '', /^Morning standup · /)
    assert.equal(sent.length, 1)
    assert.ok(
      sent[0]!.message.includes(scheduledAgentFolder({ root, id: setup.id }).folder),
    )
    const view = await readScheduledAgentView({ root, id: setup.id })
    assert.equal(view.runs[0]?.conversationId, conversationId)

    const task = await createAgentConversation({ root, input: { typeId: 'task' } })
    await assert.rejects(
      startScheduledRun({ root, id: task.id, conversationRunner: runner, now }),
      /no Scheduled agent/,
    )
    const state = JSON.parse(
      await readFile(join(root, '.agent-center', 'scheduled-agents.json'), 'utf8'),
    ) as { runs: { agentId: string; outcome: string }[] }
    assert.equal(state.runs.at(-1)?.agentId, task.id)
    assert.equal(state.runs.at(-1)?.outcome, 'failed')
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
  return { status: response.status, body: (await response.json()) as any }
}

test('Scheduled agent API: view, pause, remove, and host-only scheduled runs', async () => {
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
    const setup = await scheduledConversation(fixture.root)
    const task = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'task' },
    })

    const waiting = await call({ url: `${base}/${setup.id}` })
    assert.equal(waiting.status, 200)
    assert.equal(waiting.body.state, 'waiting')
    assert.ok((await call({ url: `${base}/${task.id}` })).status >= 400)
    const notReady = await call({ url: `${base}/${setup.id}/run`, body: {} })
    assert.ok(notReady.status >= 400)

    await writeSchedule({ root: fixture.root, id: setup.id, writtenAt: new Date() })
    const paused = await call({
      url: `${base}/${setup.id}/paused`,
      body: { paused: true },
    })
    assert.equal(paused.status, 200)
    assert.equal((await call({ url: `${base}/${setup.id}` })).body.state, 'paused')

    assert.ok((await call({ url: `${base}/scheduled-runs`, body: {} })).status >= 400)
    const fired = await call({
      url: `${base}/scheduled-runs`,
      body: {},
      headers: { 'x-agent-center-host': hostToken },
    })
    assert.equal(fired.status, 200)
    assert.deepEqual(fired.body, { runs: [] })

    const removed = await call({ url: `${base}/${setup.id}`, method: 'DELETE', body: {} })
    assert.equal(removed.status, 200)
    assert.equal((await call({ url: `${base}/${setup.id}` })).body.state, 'waiting')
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
