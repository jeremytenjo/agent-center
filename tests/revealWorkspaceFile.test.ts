import assert from 'node:assert/strict'
import test from 'node:test'

import { projectRelativePath } from '../src/pages/WorkspacePage/utils/revealWorkspaceFile/revealWorkspaceFile'

const workspaces = [
  { id: 'main', path: '/repo', main: true },
  { id: 'wt', path: '/repo/.agent-center/worktrees/f/a', main: false },
  { id: 'app-data', path: '/data/projects/p1/worktrees/f/a', main: false },
]

test('main workspace files reveal at their own path', () => {
  assert.equal(
    projectRelativePath({ path: 'src/app.ts', workspaceId: 'main', workspaces: [] }),
    'src/app.ts',
  )
})

test('worktree files reveal inside the worktree folder', () => {
  assert.equal(
    projectRelativePath({ path: 'src/app.ts', workspaceId: 'wt', workspaces }),
    '.agent-center/worktrees/f/a/src/app.ts',
  )
})

test("a worktree in the project's app data reveals by its absolute path", () => {
  // The desktop host checks it lies in that project's app data folder.
  assert.equal(
    projectRelativePath({ path: 'a.ts', workspaceId: 'app-data', workspaces }),
    '/data/projects/p1/worktrees/f/a/a.ts',
  )
})

test('a missing worktree is refused', () => {
  assert.throws(() =>
    projectRelativePath({ path: 'a.ts', workspaceId: 'gone', workspaces }),
  )
})
