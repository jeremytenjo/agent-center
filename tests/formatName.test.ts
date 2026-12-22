import assert from 'node:assert/strict'
import test from 'node:test'

import { capitalizeName } from '../src/utils/lib/formatName/formatName'

test('capitalizes each lowercase word in a display name', () => {
  assert.equal(capitalizeName('Setup assistant'), 'Setup Assistant')
  assert.equal(capitalizeName('Agent Center Assistant'), 'Agent Center Assistant')
  assert.equal(capitalizeName('agent-center helper'), 'Agent-Center Helper')
  assert.equal(capitalizeName('dsh helper'), 'Dsh Helper')
  assert.equal(capitalizeName('myAgent'), 'myAgent')
})
