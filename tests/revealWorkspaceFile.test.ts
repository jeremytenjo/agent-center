import assert from 'node:assert/strict'
import test from 'node:test'

import { projectRelativePath } from '../src/pages/WorkspacePage/utils/revealWorkspaceFile/revealWorkspaceFile'

const workspaces = [
  { id: 'main', path: '/repo', main: true },
  { id: 'wt', path: '/repo/.agent-center/worktrees/f/a', main: false },
  { id: 'outside', path: '/elsewhere/a', main: false },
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

test('a worktree outside the project or a missing one is refused', () => {
  assert.throws(() =>
    projectRelativePath({ path: 'a.ts', workspaceId: 'outside', workspaces }),
  )
  assert.throws(() =>
    projectRelativePath({ path: 'a.ts', workspaceId: 'gone', workspaces }),
  )
})
