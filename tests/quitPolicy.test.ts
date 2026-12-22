import assert from 'node:assert/strict'
import test from 'node:test'

import { createQuitPolicy } from '../desktop/quitPolicy/createQuitPolicy'

test('on macOS a quit keeps Agent Center in the menu bar until the menu bar quits it', () => {
  const policy = createQuitPolicy({ platform: 'darwin', env: {} })
  assert.equal(policy.exits(), false)
  policy.allow()
  assert.equal(policy.exits(), true)
})

test('other platforms and test runs quit normally', () => {
  assert.equal(createQuitPolicy({ platform: 'linux', env: {} }).exits(), true)
  assert.equal(createQuitPolicy({ platform: 'win32', env: {} }).exits(), true)
  assert.equal(
    createQuitPolicy({ platform: 'darwin', env: { AGENT_CENTER_TEST: '1' } }).exits(),
    true,
  )
})
