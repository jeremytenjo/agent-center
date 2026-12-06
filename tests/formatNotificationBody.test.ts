import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatNotificationBody } from '../src/components/NotificationPopover/utils/formatNotificationBody/formatNotificationBody'

test('formats a prefixed API error as its readable message', () => {
  assert.equal(
    formatNotificationBody({
      body: 'Test feature: {"type":"error","status":400,"error":{"message":"Model is unavailable."}}',
    }).body,
    'Test feature: Model is unavailable.',
  )
})

test('formats other JSON and preserves ordinary or malformed text', () => {
  assert.equal(formatNotificationBody({ body: '{"count":2}' }).body, '{\n  "count": 2\n}')
  assert.equal(
    formatNotificationBody({ body: 'Done [with notes]' }).body,
    'Done [with notes]',
  )
  assert.equal(
    formatNotificationBody({ body: 'Ordinary message' }).body,
    'Ordinary message',
  )
})
