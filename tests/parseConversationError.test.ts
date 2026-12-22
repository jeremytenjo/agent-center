import assert from 'node:assert/strict'
import test from 'node:test'

import { parseConversationError } from '../src/modules/conversations/lib/parseConversationError/parseConversationError'

test('reads the provider message and metadata from an error payload', () => {
  const error = parseConversationError({
    text: '{"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6.1-terra\' model is not supported when using Codex with a ChatGPT account.","code":"model_not_found"}}',
  })
  assert.ok(error)
  assert.equal(
    error.message,
    "The 'gpt-6.1-terra' model is not supported when using Codex with a ChatGPT account.",
  )
  assert.equal(error.status, '400')
  assert.equal(error.type, 'invalid_request_error')
  assert.equal(error.code, 'model_not_found')
  assert.match(error.details, /^\{\n {2}"type": "error",/)
})

test('reads a JSON-RPC style error message and code', () => {
  const error = parseConversationError({
    text: '{"code":-32603,"message":"The request could not be completed."}',
  })
  assert.ok(error)
  assert.equal(error.message, 'The request could not be completed.')
  assert.equal(error.code, '-32603')
  assert.equal(error.type, undefined)
})

test('reads a string error field', () => {
  const error = parseConversationError({ text: '{"error":"The agent stopped."}' })
  assert.ok(error)
  assert.equal(error.message, 'The agent stopped.')
})

test('leaves plain text and JSON without a message alone', () => {
  assert.equal(parseConversationError({ text: 'The request failed.' }), null)
  assert.equal(parseConversationError({ text: '{"ok":false}' }), null)
  assert.equal(parseConversationError({ text: '["not","an","error"]' }), null)
  assert.equal(parseConversationError({ text: '{"message":' }), null)
})
