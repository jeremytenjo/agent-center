import assert from 'node:assert/strict'
import test from 'node:test'

import { finalTurnError } from '../src/server/agents/turnEngine/finalTurnError/finalTurnError'

const runtimeLabel = 'Claude Code'

test('a turn that ends with no text reports it instead of reading as interrupted', () => {
  assert.match(
    finalTurnError({
      event: { text: '', reason: { kind: 'completed' } },
      runtimeLabel,
    }) ?? '',
    /finished without a response/,
  )
  assert.equal(
    finalTurnError({
      event: { text: 'Done.', reason: { kind: 'completed' } },
      runtimeLabel,
    }),
    undefined,
  )
  // A stopped turn is not an error, with or without text.
  assert.equal(
    finalTurnError({
      event: { text: '', reason: { kind: 'interrupted' } },
      runtimeLabel,
    }),
    undefined,
  )
})

test('a failed turn keeps its own error', () => {
  assert.equal(
    finalTurnError({
      event: { text: '', reason: { kind: 'error', error: { message: 'Rate limited.' } } },
      runtimeLabel,
    }),
    'Rate limited.',
  )
  assert.equal(
    finalTurnError({
      event: { text: 'partial', reason: { kind: 'max_turns' } },
      runtimeLabel,
    }),
    'Claude Code finished with max_turns.',
  )
})
