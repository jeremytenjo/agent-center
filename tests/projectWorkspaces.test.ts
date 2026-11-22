import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { listProjectWorkspaces } from '../src/core/repositories/listProjectWorkspaces/listProjectWorkspaces'

test('lists the project checkout and linked worktrees with their branches and commit dates', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-workspaces-'))
  const root = join(directory, 'project')
  const run = (args: string[]) => execFileSync('git', args, { stdio: 'ignore' })
  try {
    run(['init', '-b', 'main', root])
    run([
      '-C',
      root,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '--allow-empty',
      '-m',
      'initial',
    ])
    run([
      '-C',
      root,
      'worktree',
      'add',
      '-b',
      'feature/example',
      join(directory, 'feature'),
    ])
    const result = await listProjectWorkspaces({ root })
    assert.equal(result.name, 'project')
    assert.deepEqual(
      result.workspaces.map((workspace) => [
        workspace.name,
        workspace.branch,
        workspace.main,
      ]),
      [
        ['Main', 'main', true],
        ['feature/example', 'feature/example', false],
      ],
    )
    assert.ok(
      result.workspaces.every(
        (workspace) =>
          workspace.lastModified && !Number.isNaN(Date.parse(workspace.lastModified)),
      ),
    )
    const [checkout, linked] = result.workspaces
    assert.equal(checkout.id, 'main')
    assert.match(linked.id, /^worktree-[0-9a-f]{12}$/)
    // The id travels in URLs, so it must not carry the branch's slash.
    assert.ok(!linked.id.includes('/'))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
