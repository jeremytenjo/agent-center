import assert from 'node:assert/strict'
import test from 'node:test'

import { describeCodexTurnFailure } from '../src/server/agents/runtimeFailures/runtimeFailures'

test('a usage limit reads as a chat notice with the reset time and time left', () => {
  const text = describeCodexTurnFailure({
    message:
      'You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 1:04 PM.',
    status: 'failed',
    now: new Date(2026, 10, 15, 12, 22, 0),
  })
  assert.match(text, /^Codex usage limit reached\./)
  assert.match(text, /resets at 1:04 PM \(in 42 minutes\)/)
  assert.doesNotMatch(text, /chatgpt\.com/)
})

test('the time left rolls to hours and handles a passed clock time', () => {
  const evening = describeCodexTurnFailure({
    message: 'You’ve hit your usage limit. try again at 6:58 PM.',
    now: new Date(2026, 10, 15, 17, 38, 0),
  })
  assert.match(evening, /\(in 1 hour 20 minutes\)/)
  const nextDay = describeCodexTurnFailure({
    message: 'You’ve hit your usage limit. try again at 6:58 PM.',
    now: new Date(2026, 10, 15, 19, 10, 0),
  })
  assert.match(nextDay, /\(in 23 hours 48 minutes\)/)
})

test('quota and rate-limit wording also become the usage-limit notice', () => {
  for (const message of [
    'Rate limit reached for this account.',
    'Insufficient quota remaining.',
  ]) {
    assert.match(
      describeCodexTurnFailure({ message, status: 'failed' }),
      /^Codex usage limit reached\./,
    )
  }
})

test('other failures keep the runtime message and fall back to a status', () => {
  assert.equal(
    describeCodexTurnFailure({
      message: 'The model returned an invalid response.',
      status: 'failed',
    }),
    'The model returned an invalid response.',
  )
  assert.equal(describeCodexTurnFailure({ status: 'failed' }), 'Codex turn failed.')
  assert.equal(describeCodexTurnFailure({}), 'Codex turn failed.')
})
