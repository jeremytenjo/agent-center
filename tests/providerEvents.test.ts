import assert from 'node:assert/strict'
import test from 'node:test'
import { providerEventSchema } from '../src/schemas/providerEvent.schema'
import {
  applyProviderEvents,
  normalizeCodexHistory,
  providerActivityItems,
  translateProviderEvent,
} from '../src/server/agents/providerEvents/providerEvents'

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
  ].flatMap(
    (input) => translateProviderEvent({ provider: 'claude', input }).events,
  )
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
