import assert from 'node:assert/strict'
import test from 'node:test'
import { providerEventSchema } from '../src/schemas/providerEvent.schema'
import {
  applyProviderEvents,
  failedTurnMessages,
  normalizeCodexHistory,
  partialResponseText,
  providerActivityItems,
  translateProviderEvent,
} from '../src/server/agents/providerEvents/providerEvents'
import { translateClaudeLine } from '../src/server/agents/claudeStream/claudeStream'

test('DeepSeek tool updates preserve call details and produce shared activity', () => {
  const started = translateProviderEvent({
    provider: 'dsh',
    input: { type: 'tool_call', callId: 'a', tool: 'read', input: { path: 'a.ts' } },
  }).events
  const finished = translateProviderEvent({
    provider: 'dsh',
    input: { type: 'tool_result', callId: 'a', result: 'ok' },
  }).events
  const activities = applyProviderEvents({
    activities: applyProviderEvents({ activities: [], events: started }).activities,
    events: finished,
  }).activities
  const [item] = providerActivityItems({ activities }).items
  assert.equal(item.tool, 'read')
  assert.deepEqual(item.arguments, { path: 'a.ts' })
  assert.equal(item.status, 'completed')
  assert.equal(item.result, 'ok')
  started
    .concat(finished)
    .forEach((event) => assert.equal(providerEventSchema.safeParse(event).success, true))
})

test('Codex events translate messages, tool activity, approval and terminal status', () => {
  const translate = (input: Record<string, unknown>) =>
    translateProviderEvent({ provider: 'codex', input }).events
  assert.deepEqual(
    translate({ method: 'item/agentMessage/delta', params: { delta: 'hello' } }),
    [{ kind: 'message', mode: 'delta', text: 'hello' }],
  )
  assert.deepEqual(
    translate({
      id: 4,
      method: 'item/commandExecution/requestApproval',
      params: { reason: 'Run tests', command: 'npm test' },
    })[0],
    {
      kind: 'approval',
      id: '4',
      approvalKind: 'command',
      title: 'Run tests',
      reason: 'Run tests',
      command: 'npm test',
    },
  )
  assert.deepEqual(
    translate({ method: 'turn/completed', params: { turn: { status: 'interrupted' } } }),
    [{ kind: 'turn', status: 'interrupted' }],
  )
  const event = translate({
    method: 'item/started',
    params: { item: { id: 'cmd', type: 'commandExecution', command: 'pwd' } },
  })[0]
  assert.equal(event.kind, 'activity')
  assert.equal(providerEventSchema.safeParse(event).success, true)
})

test('unsupported events and incomplete final status are not invented', () => {
  assert.deepEqual(
    translateProviderEvent({ provider: 'dsh', input: { type: 'final', text: 'done' } })
      .events,
    [],
  )
  assert.deepEqual(
    translateProviderEvent({
      provider: 'codex',
      input: { method: 'item/started', params: { item: { id: 'x', type: 'unknown' } } },
    }).events,
    [],
  )
})

test('Codex history projection retains provider details and unknown items', () => {
  const history = {
    turns: [
      {
        items: [
          { id: 'c', type: 'commandExecution', command: 'pwd', aggregatedOutput: '/tmp' },
          { id: 'x', type: 'agentMessage', text: 'done' },
        ],
      },
    ],
  }
  const result = normalizeCodexHistory({ history }).history
  assert.equal(result.turns[0].items[0].aggregatedOutput, '/tmp')
  assert.equal(result.turns[0].items[0].id, 'c')
  assert.deepEqual(result.turns[0].items[1], history.turns[0].items[1])
})

test('feature chat exposes DeepSeek tool activity through the shared projection', async () => {
  const { chmod, writeFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const { createAgentRunner } =
    await import('../src/server/agents/agentRunner/agentRunner')
  const { createTempRepository } = await import('./helpers/fixtures')
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-dsh-activity')
  await writeFile(
    executable,
    `#!/usr/bin/env node
process.stdin.resume()
process.stdin.on('end', () => {
  console.log(JSON.stringify({ type: 'tool_call', callId: 'one', tool: 'read', input: { path: 'sample.ts' } }))
  console.log(JSON.stringify({ type: 'tool_result', callId: 'one', result: 'ok' }))
  setTimeout(() => console.log(JSON.stringify({ type: 'final', reason: { kind: 'completed' }, text: 'done' })), 1000)
})
`,
  )
  await chmod(executable, 0o755)
  const previousKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-key'
  const runner = createAgentRunner({ root: fixture.root, dshCommand: executable })
  try {
    await runner.sendFeature({
      featureId: fixture.featureId,
      message: 'Read',
      model: 'deepseek-flash',
    })
    const deadline = Date.now() + 5000
    let observed = false
    while (Date.now() < deadline) {
      const state = await runner.inspectFeature({ featureId: fixture.featureId })
      const items =
        state.history?.turns?.flatMap((turn: { items: any[] }) => turn.items) ?? []
      const tool = items.find((item: any) => item.type === 'mcpToolCall')
      if (tool?.status === 'completed') {
        assert.equal(tool.tool, 'read')
        assert.equal(tool.result, 'ok')
        observed = true
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
    assert.equal(observed, true)
    const doneDeadline = Date.now() + 5000
    while (
      (await runner.inspectFeature({ featureId: fixture.featureId })).busy &&
      Date.now() < doneDeadline
    )
      await new Promise((resolve) => setTimeout(resolve, 30))
    assert.equal(
      (await runner.inspectFeature({ featureId: fixture.featureId })).busy,
      false,
    )
  } finally {
    runner.close()
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previousKey
    await fixture.cleanup()
  }
})

test('complete agent narration becomes ordered update items between tool activity', () => {
  const events = [
    { type: 'text', text: 'Reading the config first.' },
    { type: 'tool_call', callId: 'a', tool: 'Bash', input: { command: 'ls' } },
    { type: 'tool_result', callId: 'a', result: 'next.config.ts' },
    { type: 'text', text: 'Root cause confirmed.' },
    { type: 'text', text: 'Root cause confirmed.' },
    { type: 'text', text: '   ' },
  ].flatMap((input) => translateProviderEvent({ provider: 'claude', input }).events)
  const { activities } = applyProviderEvents({ activities: [], events })
  const items = providerActivityItems({ activities }).items
  assert.deepEqual(
    items.map((item) => [item.type, item.text ?? item.tool]),
    [
      ['agentUpdate', 'Reading the config first.'],
      ['mcpToolCall', 'Bash'],
      ['agentUpdate', 'Root cause confirmed.'],
    ],
  )
  const codexDelta = applyProviderEvents({
    activities: [],
    events: [{ kind: 'message', mode: 'delta', text: 'partial' }],
  }).activities
  assert.deepEqual(codexDelta, [])
})

test('Claude TodoWrite becomes one replaceable plan and stays out of tool activity', () => {
  const state: { text: string; planCallIds?: Set<string> } = { text: '' }
  const write = (id: string, todos: unknown[]) =>
    translateClaudeLine({
      line: {
        type: 'assistant',
        message: {
          content: [{ type: 'tool_use', id, name: 'TodoWrite', input: { todos } }],
        },
      },
      state,
    })
  const first = write('t1', [
    {
      content: 'Remove packages',
      activeForm: 'Removing packages',
      status: 'in_progress',
    },
    { content: 'Run tests', activeForm: 'Running tests', status: 'pending' },
  ])
  const result = translateClaudeLine({
    line: {
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] },
    },
    state,
  })
  assert.deepEqual(result, [])
  const second = write('t2', [
    { content: 'Remove packages', activeForm: 'Removing packages', status: 'completed' },
    { content: 'Run tests', activeForm: 'Running tests', status: 'in_progress' },
  ])
  const events = [...first, ...second].flatMap(
    (input) => translateProviderEvent({ provider: 'claude', input }).events,
  )
  events.forEach((event) =>
    assert.equal(providerEventSchema.safeParse(event).success, true),
  )
  const items = providerActivityItems({
    activities: applyProviderEvents({ activities: [], events }).activities,
  }).items
  assert.equal(items.length, 1)
  assert.equal(items[0].type, 'agentPlan')
  assert.deepEqual(items[0].plan, [
    { text: 'Remove packages', status: 'completed', activeText: 'Removing packages' },
    { text: 'Run tests', status: 'in_progress', activeText: 'Running tests' },
  ])
})

test('Codex plan updates translate to the shared plan shape and survive trimming', () => {
  const [plan] = translateProviderEvent({
    provider: 'codex',
    input: {
      method: 'turn/plan/updated',
      params: {
        plan: [
          { step: 'Read the code', status: 'completed' },
          { step: 'Edit the runner', status: 'inProgress' },
          { step: 'Run tests', status: 'pending' },
          { step: '', status: 'pending' },
        ],
      },
    },
  }).events
  assert.deepEqual(plan, {
    kind: 'plan',
    items: [
      { text: 'Read the code', status: 'completed' },
      { text: 'Edit the runner', status: 'in_progress' },
      { text: 'Run tests', status: 'pending' },
    ],
  })
  const tools = Array.from({ length: 250 }, (_, index) => ({
    kind: 'activity' as const,
    id: `c${index}`,
    type: 'commandExecution' as const,
    status: 'completed',
  }))
  const activities = applyProviderEvents({
    activities: [],
    events: [plan, ...tools],
  }).activities
  assert.equal(activities.length, 200)
  assert.equal(activities.filter((item) => item.kind === 'plan').length, 1)
})

test('partialResponseText preserves streamed updates on failure and skips repeated errors', () => {
  const claudeEvents = [
    { type: 'text', text: 'Inspecting the mobile pages.' },
    { type: 'text', text: 'Page 1: header overlaps on narrow screens.' },
    { type: 'text', text: "You've hit your 5-hour limit · resets 5:20pm" },
  ].flatMap((input) => translateProviderEvent({ provider: 'claude', input }).events)
  const { activities } = applyProviderEvents({ activities: [], events: claudeEvents })
  assert.equal(
    partialResponseText({
      activities,
      text: "You've hit your 5-hour limit · resets 5:20pm",
      error: "You've hit your 5-hour limit · resets 5:20pm",
    }).text,
    'Inspecting the mobile pages.\n\nPage 1: header overlaps on narrow screens.',
  )

  // Cumulative chunks (Antigravity) collapse to the latest prefix-extending text.
  const cumulativeEvents = [
    { type: 'text', text: 'Hello' },
    { type: 'text', text: 'Hello world' },
    { type: 'text', text: 'Hello world!' },
  ].flatMap((input) => translateProviderEvent({ provider: 'antigravity', input }).events)
  const cumulative = applyProviderEvents({ activities: [], events: cumulativeEvents })
  assert.equal(
    partialResponseText({
      activities: cumulative.activities,
      text: 'Hello world!',
      error: 'Connection dropped.',
    }).text,
    'Hello world!',
  )

  assert.deepEqual(
    failedTurnMessages({
      activities,
      error: "You've hit your 5-hour limit · resets 5:20pm",
      errorMessage: {
        role: 'error',
        text: "You've hit your 5-hour limit · resets 5:20pm",
      },
    }).messages,
    [
      {
        role: 'agent',
        text: 'Inspecting the mobile pages.\n\nPage 1: header overlaps on narrow screens.',
      },
      {
        role: 'error',
        text: "You've hit your 5-hour limit · resets 5:20pm",
      },
    ],
  )
})

test('Codex file changes with object kinds become string labels', () => {
  const { events } = translateProviderEvent({
    provider: 'codex',
    input: {
      method: 'item/completed',
      params: {
        item: {
          id: 'fc-1',
          type: 'fileChange',
          changes: [
            { path: 'a.ts', kind: { type: 'update', move_path: null }, diff: '+x' },
            { path: 'b.ts', kind: 'add' },
          ],
        },
      },
    },
  })
  assert.deepEqual((events[0] as { changes?: unknown }).changes, [
    { path: 'a.ts', kind: 'update', diff: '+x' },
    { path: 'b.ts', kind: 'add' },
  ])
  assert.equal(providerEventSchema.safeParse(events[0]).success, true)
})
