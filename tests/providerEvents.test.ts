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
