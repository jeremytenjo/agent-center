import assert from 'node:assert/strict'
import test from 'node:test'

import { readAppHistoryShortcut } from '../desktop/appHistoryShortcut/appHistoryShortcut'

test('maps Cmd+Left and Cmd+Right to app history outside text fields', () => {
  assert.deepEqual(
    readAppHistoryShortcut({
      key: 'ArrowLeft',
      meta: true,
      shift: false,
      alt: false,
      editableFocus: false,
    }),
    { action: 'back' },
  )
  assert.deepEqual(
    readAppHistoryShortcut({
      key: 'ArrowRight',
      meta: true,
      shift: false,
      alt: false,
      editableFocus: false,
    }),
    { action: 'forward' },
  )
})

test('leaves editing keys and other combinations alone', () => {
  assert.deepEqual(
    readAppHistoryShortcut({
      key: 'ArrowLeft',
      meta: true,
      shift: false,
      alt: false,
      editableFocus: true,
    }),
    { action: null },
  )
  assert.deepEqual(
    readAppHistoryShortcut({
      key: 'ArrowLeft',
      meta: false,
      shift: false,
      alt: false,
      editableFocus: false,
    }),
    { action: null },
  )
  assert.deepEqual(
    readAppHistoryShortcut({
      key: 'ArrowRight',
      meta: true,
      shift: true,
      alt: false,
      editableFocus: false,
    }),
    { action: null },
  )
  assert.deepEqual(
    readAppHistoryShortcut({
      key: 'a',
      meta: true,
      shift: false,
      alt: false,
      editableFocus: false,
    }),
    { action: null },
  )
})
