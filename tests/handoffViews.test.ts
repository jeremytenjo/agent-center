import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { agentHiddenEnvKeys } from '../src/core/agents/agentHiddenEnvKeys/agentHiddenEnvKeys'
import { createAgentModelConnection } from '../src/core/agents/agentModelSettings/agentModelSettings'
import { fileURLToPath } from 'node:url'
import test, { before } from 'node:test'

import {
  clearHandoffAttention,
  noteHandoffWaiting,
} from '../src/modules/handoffs/core/handoffWaiting/handoffWaiting'
import { flagHandoffAttention } from '../src/modules/handoffs/core/handoffDispatch/handoffDispatch'
import { getHandoffOverview } from '../src/modules/handoffs/core/handoffOverview/handoffOverview'
import { getHandoffView } from '../src/modules/handoffs/core/handoffViews/handoffViews'
import {
  publishHandoffChanges,
  readHandoffChangeSignal,
} from '../src/modules/handoffs/core/handoffChanges/handoffChanges'
import { requestInitiativeAuthorization } from '../src/modules/handoffs/core/initiatives/initiatives'
import { createHandoffCoordinator } from '../src/modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import {
  acceptingManager,
  authorizedInitiativeViaTools,
  callTool,
  configureTestCredentials,
  createAndDispatch,
  createFakeRuntime,
  reportingImplementation,
  revision,
  settle,
  setupManager,
} from './helpers/fakeHandoffRuntime'
import { createTempRepository } from './helpers/fixtures'

before(async () => {
  await configureTestCredentials()
})

async function runCoordinator(props: {
  root: string
  implementation: Parameters<typeof createFakeRuntime>[0]['turns']['implementation']
}) {
  const runtime = createFakeRuntime({
    root: props.root,
    turns: { implementation: props.implementation, manager: acceptingManager },
  })
  const coordinator = createHandoffCoordinator({
    root: props.root,
    runtime: runtime.port,
    intervalMs: 60_000,
  })
  try {
    await settle({ kick: coordinator.kick })
  } finally {
    coordinator.close()
  }
}

async function createHandoff(props: {
  root: string
  managerId: string
  initiativeId: string
  title: string
}) {
  const created = await callTool({
    root: props.root,
    conversationId: props.managerId,
    role: 'manager',
    tool: 'handoff_create',
    input: { initiativeId: props.initiativeId, title: props.title, revision },
  })
  assert.ok(created.ok, created.error?.message ?? '')
  return { handoffId: created.result.handoff.id as string }
}

test('attention is classified once: the filter, the counts and each item agree', async () => {
  const fixture = await createTempRepository()
  try {
    const { root } = fixture
    const { manager } = await setupManager({ root })
    const { initiativeId } = await authorizedInitiativeViaTools({
      root,
      managerId: manager.id,
    })
    // An accepted handoff.
    const { handoffId: accepted } = await createAndDispatch({
      root,
      managerId: manager.id,
      initiativeId,
      title: 'Accepted',
    })
    await runCoordinator({ root, implementation: reportingImplementation })
    // A failed handoff: the turn ends without a report.
    const { handoffId: failed } = await createAndDispatch({
      root,
      managerId: manager.id,
      initiativeId,
      title: 'Failed',
    })
    await runCoordinator({
      root,
      implementation: async () => ({ reply: 'Changed things.' }),
    })
    // A draft handoff the coordinator flagged for a person.
    const { handoffId: flagged } = await createHandoff({
      root,
      managerId: manager.id,
      initiativeId,
      title: 'Flagged',
    })
    await flagHandoffAttention({
      root,
      handoffId: flagged,
      reason: 'Pick a destination.',
    })
    // A draft handoff with nothing to do.
    const { handoffId: draft } = await createHandoff({
      root,
      managerId: manager.id,
      initiativeId,
      title: 'Draft',
    })
    // An initiative that waits for authorization.
    const pending = await callTool({
      root,
      conversationId: manager.id,
      role: 'manager',
      tool: 'initiative_create',
      input: {
        title: 'Pending',
        objective: 'Needs a human.',
        scope: { scope: 'Small.', requirements: ['One'], acceptanceCriteria: ['Two'] },
      },
    })
    assert.ok(pending.ok, pending.error?.message ?? '')
    const pendingId = pending.result.initiative.id as string
    await requestInitiativeAuthorization({
      root,
      initiativeId: pendingId,
      expectedScopeVersion: 1,
    })

    const all = await getHandoffOverview({ root })
    const items = all.initiatives.flatMap((item) => item.handoffs)
    const byId = Object.fromEntries(items.map((item) => [item.handoff.id, item]))
    assert.equal(byId[accepted].attention, null)
    assert.equal(byId[failed].attention?.kind, 'failure')
    assert.match(byId[failed].attention?.reason ?? '', /without a report/i)
    assert.equal(byId[flagged].attention?.kind, 'intervention')
    assert.equal(byId[flagged].attention?.reason, 'Pick a destination.')
    assert.equal(byId[draft].attention, null)
    const pendingItem = all.initiatives.find((item) => item.initiative.id === pendingId)
    assert.equal(pendingItem?.attention?.kind, 'authorization')

    // The attention filter returns exactly the items marked, plus the initiative waiting on a person.
    const attention = await getHandoffOverview({ root, query: { filter: 'attention' } })
    const marked = items.filter((item) => item.attention).map((item) => item.handoff.id)
    assert.deepEqual(
      attention.initiatives
        .flatMap((item) => item.handoffs.map((h) => h.handoff.id))
        .sort(),
      marked.sort(),
    )
    assert.ok(attention.initiatives.some((item) => item.initiative.id === pendingId))
    // Each item counts once: two handoffs and one initiative.
    assert.deepEqual(all.summary, { active: 0, queued: 0, attention: 3, completed: 2 })
    assert.equal(attention.summary.attention, all.summary.attention)

    const completed = await getHandoffOverview({ root, query: { filter: 'completed' } })
    assert.deepEqual(
      completed.initiatives
        .flatMap((item) => item.handoffs.map((h) => h.handoff.id))
        .sort(),
      [accepted, failed].sort(),
    )
    const initiative = all.initiatives.find((item) => item.initiative.id === initiativeId)
    assert.deepEqual(initiative?.progress, { accepted: 1, total: 4 })
    // Attention comes first within an initiative.
    assert.deepEqual(
      initiative?.handoffs
        .slice(0, 2)
        .map((item) => item.handoff.id)
        .sort(),
      [failed, flagged].sort(),
    )

    // An unrelated conversation sees nothing; the Manager sees its records.
    const scoped = await getHandoffOverview({
      root,
      query: { conversationId: manager.id },
    })
    assert.equal(scoped.relations.managed, true)
    assert.equal(scoped.initiatives.length, 2)
    const other = await getHandoffOverview({
      root,
      query: { conversationId: '00000000-0000-4000-8000-000000000000' },
    })
    assert.deepEqual(other.initiatives, [])
    assert.deepEqual(other.summary, { active: 0, queued: 0, attention: 0, completed: 0 })

    // The detail view carries the report, the attention and the conversations it names.
    const view = await getHandoffView({ root, handoffId: accepted })
    assert.equal(view.reports.length, 1)
    assert.equal(view.attention, null)
    assert.ok(view.conversationIds.includes(manager.id))
    const failedView = await getHandoffView({ root, handoffId: failed })
    assert.equal(failedView.attention?.kind, 'failure')
    await assert.rejects(
      getHandoffView({ root, handoffId: '00000000-0000-4000-8000-000000000000' }),
      /does not exist/,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('initiatives page by cursor without gaps or repeats', async () => {
  const fixture = await createTempRepository()
  try {
    const { root } = fixture
    const { manager } = await setupManager({ root })
    const created: string[] = []
    for (let index = 0; index < 5; index += 1)
      created.push(
        (await authorizedInitiativeViaTools({ root, managerId: manager.id }))
          .initiativeId,
      )
    const seen: string[] = []
    let cursor: string | undefined
    for (let page = 0; page < 5; page += 1) {
      const result = await getHandoffOverview({
        root,
        query: { limit: 2, ...(cursor ? { cursor } : {}) },
      })
      seen.push(...result.initiatives.map((item) => item.initiative.id))
      if (!result.nextCursor) break
      cursor = result.nextCursor
    }
    assert.equal(seen.length, 5)
    assert.deepEqual([...seen].sort(), [...created].sort())
    // Newest first among open initiatives.
    assert.deepEqual(seen, [...created].reverse())
    await assert.rejects(getHandoffOverview({ root, query: { limit: 500 } }))
  } finally {
    await fixture.cleanup()
  }
})

test('the change signal names changed records once, after they are persisted', async () => {
  const fixture = await createTempRepository()
  try {
    const { root } = fixture
    const { manager } = await setupManager({ root })
    const { initiativeId } = await authorizedInitiativeViaTools({
      root,
      managerId: manager.id,
    })
    const first = await publishHandoffChanges({ root })
    assert.ok(first.change)
    assert.deepEqual(first.change.initiativeIds, [initiativeId])
    assert.deepEqual(first.change.handoffIds, [])
    assert.deepEqual((await readHandoffChangeSignal({ root })).signal, first.change)
    // Nothing new: no signal, so the watcher does not broadcast twice.
    assert.equal((await publishHandoffChanges({ root })).change, null)

    const { handoffId } = await createHandoff({
      root,
      managerId: manager.id,
      initiativeId,
      title: 'Signal',
    })
    const second = await publishHandoffChanges({ root })
    assert.ok(second.change)
    assert.ok(second.change.sequence > first.change.sequence)
    assert.deepEqual(second.change.handoffIds, [handoffId])
    assert.deepEqual(second.change.initiativeIds, [initiativeId])
  } finally {
    await fixture.cleanup()
  }
})

test('waiting notes are not repeated and attention clears only for its own reason', async () => {
  const fixture = await createTempRepository()
  try {
    const { root } = fixture
    const { manager } = await setupManager({ root })
    const { initiativeId } = await authorizedInitiativeViaTools({
      root,
      managerId: manager.id,
    })
    const { handoffId: draft } = await createHandoff({
      root,
      managerId: manager.id,
      initiativeId,
      title: 'Draft',
    })
    // Only a queued handoff waits.
    assert.equal(
      (await noteHandoffWaiting({ root, handoffId: draft, reason: 'Busy.' })).recorded,
      false,
    )
    const { handoffId } = await createAndDispatch({
      root,
      managerId: manager.id,
      initiativeId,
      title: 'Queued',
    })
    assert.equal(
      (await noteHandoffWaiting({ root, handoffId, reason: 'Busy.' })).recorded,
      true,
    )
    assert.equal(
      (await noteHandoffWaiting({ root, handoffId, reason: 'Busy.' })).recorded,
      false,
    )
    assert.equal(
      (await noteHandoffWaiting({ root, handoffId, reason: 'Other.' })).recorded,
      true,
    )
    const overview = await getHandoffOverview({ root })
    const item = overview.initiatives[0].handoffs.find(
      (entry) => entry.handoff.id === handoffId,
    )
    assert.equal(item?.waiting?.reason, 'Other.')

    await flagHandoffAttention({ root, handoffId, reason: 'Ownership unknown.' })
    assert.equal(
      (await clearHandoffAttention({ root, handoffId, reason: 'Something else.' }))
        .cleared,
      false,
    )
    assert.equal(
      (await clearHandoffAttention({ root, handoffId, reason: 'Ownership unknown.' }))
        .cleared,
      true,
    )
    const view = await getHandoffView({ root, handoffId })
    assert.equal(view.handoff.attentionReason, null)
    assert.equal(view.attention, null)
  } finally {
    await fixture.cleanup()
  }
})

test('the host token comes from an inherited pipe and never stays in the environment', async () => {
  const modulePath = fileURLToPath(
    new URL('../src/server/hostToken/readHostToken/readHostToken.ts', import.meta.url),
  )
  const script = `
    const { readHostToken } = await import(${JSON.stringify(modulePath)})
    const first = readHostToken().token
    const second = readHostToken().token
    console.log(JSON.stringify({
      first,
      second,
      fd: process.env.AGENT_CENTER_HOST_TOKEN_FD ?? null,
      env: process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN ?? null,
    }))
  `
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', script],
    {
      env: { ...process.env, AGENT_CENTER_HOST_TOKEN_FD: '3' },
      stdio: ['ignore', 'pipe', 'inherit', 'pipe'],
    },
  )
  const pipe = child.stdio[3] as NodeJS.WritableStream
  pipe.end('piped-token-123\n')
  let output = ''
  child.stdout?.on('data', (chunk) => (output += String(chunk)))
  const code = await new Promise<number | null>((resolve) => child.on('close', resolve))
  assert.equal(code, 0)
  assert.deepEqual(JSON.parse(output.trim().split('\n').at(-1) ?? '{}'), {
    first: 'piped-token-123',
    second: 'piped-token-123',
    fd: null,
    env: null,
  })
})

test('a desktop-started server ignores an inherited host token variable', async () => {
  const modulePath = fileURLToPath(
    new URL('../src/server/hostToken/readHostToken/readHostToken.ts', import.meta.url),
  )
  const script = `
    const { readHostToken } = await import(${JSON.stringify(modulePath)})
    console.log(JSON.stringify({
      token: readHostToken().token ?? null,
      env: process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN ?? null,
    }))
  `
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', script],
    {
      env: {
        ...process.env,
        AGENT_CENTER_DESKTOP: '1',
        AGENT_CENTER_PUBLISHING_HOST_TOKEN: 'inherited-token',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  let output = ''
  child.stdout?.on('data', (chunk) => (output += String(chunk)))
  const code = await new Promise<number | null>((resolve) => child.on('close', resolve))
  assert.equal(code, 0)
  // No pipe means no token: host-only mutations stay refused, and the
  // variable is still removed so nothing spawned inherits it.
  assert.deepEqual(JSON.parse(output.trim().split('\n').at(-1) ?? '{}'), {
    token: null,
    env: null,
  })
})

test('agent runtimes never inherit Agent Center local credentials', () => {
  const saved = {
    browser: process.env.AGENT_CENTER_BROWSER_CONTROL_TOKEN,
    host: process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN,
  }
  process.env.AGENT_CENTER_BROWSER_CONTROL_TOKEN = 'browser-secret'
  process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN = 'host-secret'
  try {
    ;(['codex', 'claude', 'dsh'] as const).forEach((runtime) => {
      const { env } = createAgentModelConnection({
        model: {
          id: `fixture-${runtime}`,
          label: 'Fixture',
          shortName: 'Fixture',
          description: 'Fixture',
          provider: 'custom',
          providerName: 'Test',
          model: 'test',
          runtime,
          command: process.execPath,
          apiKey: null,
          auth: { type: 'cli' },
          enabled: true,
        } as unknown as Parameters<typeof createAgentModelConnection>[0]['model'],
      })
      agentHiddenEnvKeys.forEach((key) =>
        assert.equal(env[key], undefined, `${runtime} ${key}`),
      )
    })
  } finally {
    if (saved.browser === undefined) delete process.env.AGENT_CENTER_BROWSER_CONTROL_TOKEN
    else process.env.AGENT_CENTER_BROWSER_CONTROL_TOKEN = saved.browser
    if (saved.host === undefined) delete process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN
    else process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN = saved.host
  }
})
