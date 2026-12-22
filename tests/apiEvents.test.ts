import assert from 'node:assert/strict'
import test from 'node:test'

import { matchesApiEvent } from '../src/utils/api/apiEvents/matchesApiEvent/matchesApiEvent'

const feature = {
  types: ['features-changed', 'project-file-changed'],
  featureId: 'checkout',
}

test('a feature page refetches only for changes under its own feature', () => {
  const event = (paths: string[]) => ({ type: 'features-changed', paths })
  assert.equal(
    matchesApiEvent({
      event: event(['checkout/.agent-center/state.json']),
      filter: feature,
    }).matches,
    true,
  )
  assert.equal(
    matchesApiEvent({
      event: event(['/repo/features/search/feature.ts']),
      filter: feature,
    }).matches,
    false,
  )
  // One merged batch that includes the feature still counts.
  assert.equal(
    matchesApiEvent({
      event: event(['search/feature.ts', '/repo/features/checkout/tasks.ts']),
      filter: feature,
    }).matches,
    true,
  )
  // The project config changes how every feature loads.
  assert.equal(
    matchesApiEvent({ event: event(['/repo/agent-center.config.ts']), filter: feature })
      .matches,
    true,
  )
  // An older server sends only `path`.
  assert.equal(
    matchesApiEvent({
      event: { type: 'features-changed', path: 'search/feature.ts' },
      filter: feature,
    }).matches,
    false,
  )
})

test('events of other types are ignored', () => {
  assert.equal(
    matchesApiEvent({
      event: { type: 'open-file', path: 'checkout/a.ts' },
      filter: feature,
    }).matches,
    false,
  )
  assert.equal(
    matchesApiEvent({
      event: { type: 'project-file-changed', path: 'x' },
      filter: feature,
    }).matches,
    true,
  )
  assert.equal(
    matchesApiEvent({ event: { type: 'features-changed' }, filter: { types: [] } })
      .matches,
    false,
  )
})
