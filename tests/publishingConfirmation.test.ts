import assert from 'node:assert/strict'
import test from 'node:test'
import { publishingNeedsConfirmation } from '../src/modules/content/core/publishing/publishingConfirmation/publishingConfirmation'

test('account setup runs without a confirmation; publishing still asks', () => {
  for (const operation of [
    'connect-browser',
    'connect-portfolio',
    'disconnect',
    'remove-from-project',
  ])
    assert.equal(publishingNeedsConfirmation({ operation }), false, operation)
  for (const operation of [
    'authorize',
    'authorize-batch',
    'connect-key',
    'set-auto-schedule',
  ])
    assert.equal(publishingNeedsConfirmation({ operation }), true, operation)
  assert.equal(publishingNeedsConfirmation(null), true)
  assert.equal(publishingNeedsConfirmation({}), true)
})
