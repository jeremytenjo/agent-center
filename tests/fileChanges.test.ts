import assert from 'node:assert/strict'
import test from 'node:test'

import {
  countDiffLines,
  summarizeFileChanges,
} from '../src/modules/conversations/lib/fileChanges/fileChanges'

test('counts changed lines in a unified diff and ignores the file headers', () => {
  const diff = [
    '--- a/file.ts',
    '+++ b/file.ts',
    '@@ -1,2 +1,3 @@',
    '-old line',
    '+new line',
    '+another line',
    ' unchanged',
  ].join('\n')
  assert.deepEqual(countDiffLines(diff), { additions: 2, deletions: 1 })
  assert.deepEqual(countDiffLines(undefined), { additions: 0, deletions: 0 })
})

test('summarizes file changes across items and accumulates repeated paths', () => {
  const summary = summarizeFileChanges([
    { changes: [{ path: 'src/a.ts', diff: '--- a\n+++ b\n+one' }] },
    {
      changes: [
        { path: 'src/a.ts', diff: '--- a\n+++ b\n+two\n-three' },
        { path: 'src/b.ts', kind: 'add', diff: '+single' },
      ],
    },
  ])
  assert.deepEqual(
    summary.files.map((file) => [file.path, file.additions, file.deletions]),
    [
      ['src/a.ts', 2, 1],
      ['src/b.ts', 1, 0],
    ],
  )
  assert.equal(summary.files[1].kind, 'add')
  assert.equal(summary.additions, 3)
  assert.equal(summary.deletions, 1)
})

test('a change without a diff still counts as a file', () => {
  const summary = summarizeFileChanges([{ changes: [{ path: 'assets/logo.png' }] }])
  assert.deepEqual(
    summary.files.map((file) => [file.path, file.additions, file.deletions]),
    [['assets/logo.png', 0, 0]],
  )
  assert.equal(summary.additions, 0)
  assert.equal(summary.deletions, 0)
})

test('summarizes stored Codex changes whose kind is an object', () => {
  const summary = summarizeFileChanges([
    {
      changes: [{ path: 'a.ts', kind: { type: 'update', move_path: null }, diff: '+x' }],
    },
  ])
  assert.equal(summary.files[0]?.kind, 'update')
})
