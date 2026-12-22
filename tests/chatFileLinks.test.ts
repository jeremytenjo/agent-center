import assert from 'node:assert/strict'
import test from 'node:test'

import { defaultUrlTransform } from 'react-markdown'
import {
  chatFileLink,
  chatMarkdownUrlTransform,
} from '../src/modules/conversations/lib/chatFileLinks/chatFileLinks'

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

test('decodes Markdown link targets once, including absolute PDF paths with spaces', () => {
  assert.deepEqual(
    chatFileLink({
      value: `${root}/jobs/deliverables/Resume%20-%20Software%20Engineer.pdf`,
      root,
      markdownLink: true,
    }),
    { path: 'jobs/deliverables/Resume - Software Engineer.pdf' },
  )
  assert.deepEqual(
    chatFileLink({ value: 'docs/100%25%20complete.md#L12', markdownLink: true }),
    { path: 'docs/100% complete.md', line: 12 },
  )
  assert.deepEqual(chatFileLink({ value: 'docs/a%20b.md' }), { path: 'docs/a%20b.md' })
  assert.deepEqual(chatFileLink({ value: 'docs/a%2520b.md', markdownLink: true }), {
    path: 'docs/a%20b.md',
  })
  for (const value of [
    'docs/%ZZ.md',
    'docs/%2e%2e/secret.md',
    'docs/%2egit/config.lock',
  ]) {
    assert.equal(chatFileLink({ value, root, markdownLink: true }), null, value)
  }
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

test('chatMarkdownUrlTransform preserves file:// URLs while keeping javascript: sanitized', () => {
  const fileUrl = `file://${root}/src/schemas/agentType.schema.ts#L62-L85`
  assert.equal(
    chatMarkdownUrlTransform({ url: fileUrl, fallback: defaultUrlTransform }).url,
    fileUrl,
  )
  assert.equal(
    chatMarkdownUrlTransform({
      url: 'javascript:alert(1)',
      fallback: defaultUrlTransform,
    }).url,
    '',
  )
  assert.equal(
    chatMarkdownUrlTransform({
      url: 'https://example.com/docs',
      fallback: defaultUrlTransform,
    }).url,
    'https://example.com/docs',
  )
})

test('resolves worktree paths against the longest matching workspace root', () => {
  const worktree = `${root}/.agent-center/worktrees/conversations/abc`
  assert.deepEqual(
    chatFileLink({
      value: `file://${worktree}/src/schemas/agentType.schema.ts#L62-L85`,
      root,
      roots: [root, worktree],
    }),
    {
      path: 'src/schemas/agentType.schema.ts',
      line: 62,
    },
  )
})
