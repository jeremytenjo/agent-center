import assert from 'node:assert/strict'
import test from 'node:test'

import { readPreviewHistoryShortcut } from '../desktop/previewHistoryShortcut/previewHistoryShortcut'

test('maps Cmd+Left and Cmd+Right to browser history', () => {
  assert.deepEqual(
    readPreviewHistoryShortcut({
      key: 'ArrowLeft',
      meta: true,
      shift: false,
      alt: false,
    }),
    { action: 'back' },
  )
  assert.deepEqual(
    readPreviewHistoryShortcut({
      key: 'ArrowRight',
      meta: true,
      shift: false,
      alt: false,
    }),
    { action: 'forward' },
  )
})

test('leaves arrow keys, modified arrows, and other keys alone', () => {
  assert.deepEqual(
    readPreviewHistoryShortcut({
      key: 'ArrowLeft',
      meta: false,
      shift: false,
      alt: false,
    }),
    { action: null },
  )
  assert.deepEqual(
    readPreviewHistoryShortcut({
      key: 'ArrowRight',
      meta: true,
      shift: true,
      alt: false,
    }),
    { action: null },
  )
  assert.deepEqual(
    readPreviewHistoryShortcut({
      key: 'ArrowLeft',
      meta: true,
      shift: false,
      alt: true,
    }),
    { action: null },
  )
  assert.deepEqual(
    readPreviewHistoryShortcut({
      key: 'r',
      meta: true,
      shift: false,
      alt: false,
    }),
    { action: null },
  )
})
