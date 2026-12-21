import assert from 'node:assert/strict'
import test from 'node:test'

import { isEmailConversationId } from '../src/schemas/email.schema'

test('recognizes the conversation attached to an email thread', () => {
  assert.equal(isEmailConversationId('email-0123456789abcdef'), true)
})

test('rejects other conversation ids', () => {
  assert.equal(isEmailConversationId('5671b41b-f431-4ed0-81e4-de31d5069598'), false)
  assert.equal(isEmailConversationId('email-notes'), false)
  assert.equal(isEmailConversationId('email-0123456789abcdef0'), false)
})
