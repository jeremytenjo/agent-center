import assert from 'node:assert/strict'
import test from 'node:test'

import { chatFileLink } from '../src/lib/chatFileLinks/chatFileLinks'

const root = '/Users/me/Dev/app'

test('reads relative project paths with folders and extensions', () => {
  assert.deepEqual(chatFileLink({ value: 'src/styles.css' }), { path: 'src/styles.css' })
  assert.deepEqual(chatFileLink({ value: './docs/builds.md' }), {
    path: 'docs/builds.md',
  })
  assert.deepEqual(chatFileLink({ value: '.agent-center/agent-types.json' }), {
    path: '.agent-center/agent-types.json',
  })
})

test('keeps line and column suffixes', () => {
  assert.deepEqual(chatFileLink({ value: 'src/a/b.tsx:42' }), {
    path: 'src/a/b.tsx',
    line: 42,
  })
  assert.deepEqual(chatFileLink({ value: 'src/a/b.tsx:42:7' }), {
    path: 'src/a/b.tsx',
    line: 42,
    column: 7,
  })
  assert.deepEqual(chatFileLink({ value: 'src/a/b.tsx#L12-L20' }), {
    path: 'src/a/b.tsx',
    line: 12,
  })
})

test('resolves absolute paths and file URLs inside the workspace root', () => {
  assert.deepEqual(chatFileLink({ value: `${root}/src/main.ts:3`, root }), {
    path: 'src/main.ts',
    line: 3,
  })
  assert.deepEqual(chatFileLink({ value: `file://${root}/renders/a%20b.mp4`, root }), {
    path: 'renders/a b.mp4',
  })
  assert.deepEqual(
    chatFileLink({
      value: `${root}/.agent-center/worktrees/x/src/a.ts`,
      root: `${root}/`,
    }),
    {
      path: '.agent-center/worktrees/x/src/a.ts',
    },
  )
})

test('rejects paths outside the workspace and text that is not a file path', () => {
  for (const value of [
    '/Users/me/Dev/other/renders/video.mp4',
    `${root}-copy/src/a.ts`,
    '/etc/hosts.conf',
    'https://example.com/a/b.ts',
    'ProjectWheel.tsx',
    'wheelWedges()',
    'src/modules/projectWheel/core/wheelGeometry',
    'npm run format',
    '<userData>/host/<commit>',
    'ac/conversations/abc',
    '~/notes/todo.md',
    'src/../../secret.ts',
    'src/.git/config.lock',
    '',
  ])
    assert.equal(chatFileLink({ value, root }), null, value)
  assert.equal(chatFileLink({ value: `${root}/src/a.ts` }), null)
})
