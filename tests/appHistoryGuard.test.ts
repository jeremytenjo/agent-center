import assert from 'node:assert/strict'
import test from 'node:test'

import { blocksAppHistoryShortcut } from '../desktop/appHistoryGuard/appHistoryGuard'

test('blocks Cmd+Left and Cmd+Right outside text fields', () => {
  assert.equal(
    blocksAppHistoryShortcut({
      key: 'ArrowLeft',
      meta: true,
      shift: false,
      alt: false,
      editableFocus: false,
    }),
    true,
  )
  assert.equal(
    blocksAppHistoryShortcut({
      key: 'ArrowRight',
      meta: true,
      shift: false,
      alt: false,
      editableFocus: false,
    }),
    true,
  )
})

test('leaves editing keys and other combinations alone', () => {
  assert.equal(
    blocksAppHistoryShortcut({
      key: 'ArrowLeft',
      meta: true,
      shift: false,
      alt: false,
      editableFocus: true,
    }),
    false,
  )
  assert.equal(
    blocksAppHistoryShortcut({
      key: 'ArrowLeft',
      meta: false,
      shift: false,
      alt: false,
      editableFocus: false,
    }),
    false,
  )
  assert.equal(
    blocksAppHistoryShortcut({
      key: 'ArrowRight',
      meta: true,
      shift: true,
      alt: false,
      editableFocus: false,
    }),
    false,
  )
  assert.equal(
    blocksAppHistoryShortcut({
      key: 'a',
      meta: true,
      shift: false,
      alt: false,
      editableFocus: false,
    }),
    false,
  )
})
