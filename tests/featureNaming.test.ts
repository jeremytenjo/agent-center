import assert from 'node:assert/strict'
import test from 'node:test'

import {
  oneLineDescription,
  provisionalTitle,
} from '../src/utils/features/featureNaming/featureNaming'

test('uses the first sentence of a multi-sentence brief', () => {
  assert.equal(
    oneLineDescription({
      title: 'Gmail alerts',
      brief:
        'Read the owner Gmail inbox and notify their iPhone about new email. Use Novu and OneSignal for delivery. Never store message bodies.',
    }),
    'Read the owner Gmail inbox and notify their iPhone about new email.',
  )
})

test('strips a leading markdown bullet and collapses whitespace', () => {
  assert.equal(
    oneLineDescription({
      title: 'Account center',
      brief: '-   Add   notification\npreferences and account deletion.',
    }),
    'Add notification preferences and account deletion.',
  )
})

test('falls back to the title when the brief is empty and caps long text', () => {
  assert.equal(
    oneLineDescription({ title: 'New feature', brief: '   ' }),
    'Draft plan for New feature.',
  )
  const long = `${'a'.repeat(260)}`
  const result = oneLineDescription({ title: 'Long', brief: long })
  assert.equal(result.length, 200)
  assert.ok(result.endsWith('…'))
})

test('derives a provisional title from the brief until the agent names it', () => {
  assert.equal(
    provisionalTitle({
      brief:
        "Read the owner's Gmail inbox and notify their iPhone about new email. Then keep the inbox in sync.",
    }),
    "Read the owner's Gmail inbox and notify their iPhone about new email",
  )
  assert.equal(provisionalTitle({ brief: '   ' }), 'Untitled feature')
  assert.ok(provisionalTitle({ brief: 'a'.repeat(200) }).length <= 72)
})
