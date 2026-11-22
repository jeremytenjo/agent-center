import assert from 'node:assert/strict'
import test from 'node:test'

import { computeInlineChanges } from '../src/components/FileEdit/inlineChanges/inlineChanges'

test('marks a replaced line as modified', () => {
  assert.deepEqual(computeInlineChanges({ before: 'a\nb\nc', after: 'a\nb2\nc' }), {
    added: [],
    modified: [2],
    deleted: [],
  })
})

test('marks inserted lines as added', () => {
  assert.deepEqual(computeInlineChanges({ before: 'a\nc', after: 'a\nb\nc' }), {
    added: [2],
    modified: [],
    deleted: [],
  })
  assert.deepEqual(computeInlineChanges({ before: 'a\nb', after: 'a\nb\nc' }), {
    added: [3],
    modified: [],
    deleted: [],
  })
})

test('marks a removed line on the line that follows it', () => {
  assert.deepEqual(computeInlineChanges({ before: 'a\nb\nc', after: 'a\nc' }), {
    added: [],
    modified: [],
    deleted: [2],
  })
})

test('pairs a replacement and marks only the extra lines', () => {
  assert.deepEqual(computeInlineChanges({ before: 'a\nb\nc', after: 'a\nx\ny\nc' }), {
    added: [3],
    modified: [2],
    deleted: [],
  })
  assert.deepEqual(computeInlineChanges({ before: 'a\nb\nc\nd', after: 'a\nx\nd' }), {
    added: [],
    modified: [2],
    deleted: [3],
  })
})

test('ignores a trailing newline change', () => {
  assert.deepEqual(computeInlineChanges({ before: 'a\nb\n', after: 'a\nb\n' }), {
    added: [],
    modified: [],
    deleted: [],
  })
  assert.deepEqual(computeInlineChanges({ before: 'a\nb\n', after: 'a\nb\nc\n' }), {
    added: [3],
    modified: [],
    deleted: [],
  })
})

test('clamps removals at the end of the document', () => {
  assert.deepEqual(computeInlineChanges({ before: 'a\nb', after: 'a' }), {
    added: [],
    modified: [],
    deleted: [1],
  })
  assert.deepEqual(computeInlineChanges({ before: 'a\n', after: '' }), {
    added: [],
    modified: [],
    deleted: [1],
  })
})
