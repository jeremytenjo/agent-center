import assert from 'node:assert/strict'
import test from 'node:test'

import {
  computeInlineChangeHunks,
  computeInlineChanges,
  hunkAtLine,
} from '../src/modules/workspace/ui/FileEdit/inlineChanges/inlineChanges'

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

test('builds previewable hunks for modified and added lines', () => {
  const modified = computeInlineChangeHunks({
    before: 'a\nb\nc',
    after: 'a\nb2\nc',
  })
  assert.equal(modified.length, 1)
  assert.deepEqual(
    {
      startLine: modified[0]?.startLine,
      endLine: modified[0]?.endLine,
      beforeStartLine: modified[0]?.beforeStartLine,
      before: modified[0]?.before,
      after: modified[0]?.after,
      additions: modified[0]?.additions,
      deletions: modified[0]?.deletions,
    },
    {
      startLine: 2,
      endLine: 2,
      beforeStartLine: 2,
      before: 'b\n',
      after: 'b2\n',
      additions: 1,
      deletions: 1,
    },
  )
  assert.equal(hunkAtLine({ hunks: modified, line: 2 })?.id, modified[0]?.id)
  assert.equal(hunkAtLine({ hunks: modified, line: 1 }), undefined)

  const added = computeInlineChangeHunks({ before: 'a\nb', after: 'a\nb\nc' })
  assert.equal(added[0]?.startLine, 3)
  assert.equal(added[0]?.endLine, 3)
  assert.equal(added[0]?.additions, 1)
  assert.equal(added[0]?.deletions, 0)
})

test('builds a deletion-only hunk on the following line', () => {
  const hunks = computeInlineChangeHunks({ before: 'a\nb\nc', after: 'a\nc' })
  assert.equal(hunks.length, 1)
  assert.equal(hunks[0]?.startLine, 2)
  assert.equal(hunks[0]?.endLine, 2)
  assert.equal(hunks[0]?.after, '')
  assert.equal(hunks[0]?.before, 'b\n')
  assert.equal(hunks[0]?.deletions, 1)
})

test('separates hunks around unchanged content', () => {
  const hunks = computeInlineChangeHunks({
    before: 'a\nb\nc',
    after: 'a\nB\nc\nd',
  })
  assert.equal(hunks.length, 2)
  assert.deepEqual(
    hunks.map((hunk) => [hunk.startLine, hunk.endLine]),
    [
      [2, 2],
      [4, 4],
    ],
  )
})

test('marks an end-of-file deletion for appending on revert', () => {
  const hunks = computeInlineChangeHunks({ before: 'a\nb', after: 'a' })
  assert.equal(hunks.length, 1)
  assert.equal(hunks[0]?.startLine, 1)
  assert.equal(hunks[0]?.atEnd, true)
  assert.equal(hunks[0]?.before, 'b')
})
