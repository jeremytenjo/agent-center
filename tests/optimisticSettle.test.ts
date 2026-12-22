import assert from 'node:assert/strict'
import test from 'node:test'

import {
  applyOptimisticArchivedAt,
  applyOptimisticConversationGroups,
  applyOptimisticFeatureAgents,
  withPendingSettle,
  withoutPendingSettle,
} from '../src/modules/conversations/lib/optimisticSettle/optimisticSettle'

/** A row the settle overlay may stamp with `archivedAt`. */
type Settleable = { id: string; archivedAt?: string }

test('applyOptimisticArchivedAt hides settled items immediately and restores them when cleared', () => {
  const items = [
    { id: 'c1', title: 'First' },
    { id: 'c2', title: 'Second', archivedAt: '2026-12-19T10:00:00.000Z' },
  ]
  const settled = withPendingSettle({
    pending: new Map(),
    key: 'conversation:c1',
    archivedAt: '2026-12-19T16:30:00.000Z',
  }).pending
  const afterSettle = applyOptimisticArchivedAt({
    items,
    pending: settled,
    keyOf: (item) => `conversation:${item.id}`,
  }).items
  assert.equal(afterSettle[0]?.archivedAt, '2026-12-19T16:30:00.000Z')
  assert.equal(afterSettle[1]?.archivedAt, '2026-12-19T10:00:00.000Z')

  // Simulates rollback on request failure: removing the pending entry restores the item.
  const reverted = withoutPendingSettle({
    pending: settled,
    key: 'conversation:c1',
  }).pending
  const afterRollback = applyOptimisticArchivedAt({
    items,
    pending: reverted,
    keyOf: (item) => `conversation:${item.id}`,
  }).items
  assert.equal(afterRollback[0]?.archivedAt, undefined)
})

test('applyOptimisticArchivedAt un-settles archived items when pending override is null', () => {
  const items = [{ id: 'c2', title: 'Second', archivedAt: '2026-12-19T10:00:00.000Z' }]
  const pending = withPendingSettle({
    pending: new Map(),
    key: 'c2',
    archivedAt: null,
  }).pending
  const afterUnsettle = applyOptimisticArchivedAt({
    items,
    pending,
    keyOf: (item) => item.id,
  }).items
  assert.equal('archivedAt' in afterUnsettle[0]!, false)
})

test('applyOptimisticConversationGroups and applyOptimisticFeatureAgents overlay pending keys', () => {
  const pending = withPendingSettle({
    pending: withPendingSettle({
      pending: new Map(),
      key: 'conversation:c1',
      archivedAt: '2026-12-19T16:30:00.000Z',
    }).pending,
    key: 'agent:feat-1:agent-1',
    archivedAt: '2026-12-19T16:30:00.000Z',
  }).pending

  const grouped = applyOptimisticConversationGroups({
    data: { groups: [{ conversations: [{ id: 'c1' }, { id: 'c2' }] as Settleable[] }] },
    pending,
  }).data
  assert.equal(
    grouped?.groups[0]?.conversations[0]?.archivedAt,
    '2026-12-19T16:30:00.000Z',
  )
  assert.equal(grouped?.groups[0]?.conversations[1]?.archivedAt, undefined)

  const features = applyOptimisticFeatureAgents({
    features: [
      { id: 'feat-1', agents: [{ id: 'agent-1' }, { id: 'agent-2' }] as Settleable[] },
    ],
    pending,
  }).features
  assert.equal(features?.[0]?.agents[0]?.archivedAt, '2026-12-19T16:30:00.000Z')
  assert.equal(features?.[0]?.agents[1]?.archivedAt, undefined)
})
