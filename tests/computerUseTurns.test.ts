import assert from 'node:assert/strict'
import test from 'node:test'

import { createComputerUseTurns } from '../src/server/agents/computerUseTurns/computerUseTurns'

test('restores parked windows only when the last running turn ends', () => {
  let notified = 0
  const turns = createComputerUseTurns({ notify: () => notified++ })
  const first = turns.begin()
  const second = turns.begin()

  first.end()
  assert.equal(notified, 0, 'another agent turn is still running')
  first.end()
  assert.equal(notified, 0, 'ending a turn twice does not count again')

  second.end()
  assert.equal(notified, 1)
})

test('an abandoned turn does not block restores forever', () => {
  let notified = 0
  let now = 0
  const turns = createComputerUseTurns({ notify: () => notified++, now: () => now })
  turns.begin()
  now = 60 * 60 * 1000
  const current = turns.begin()
  current.end()
  assert.equal(notified, 0, 'an hour-old turn may still be working')

  now = 7 * 60 * 60 * 1000
  turns.begin().end()
  assert.equal(notified, 1, 'a turn older than six hours is ignored')
})
