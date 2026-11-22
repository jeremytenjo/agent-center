import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import type { ProviderActivity } from '../src/schemas/providerEvent.schema'

import {
  appendWorkingTreeChanges,
  readGitChanges,
  readGitRevision,
} from '../src/server/agents/gitChanges/gitChanges'

const git = (root: string, args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' })

test('reads working-tree file changes for the response card', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-git-changes-'))
  try {
    git(root, ['init'])
    git(root, ['config', 'user.email', 'agent@example.com'])
    git(root, ['config', 'user.name', 'Agent'])
    await writeFile(join(root, 'example.ts'), 'const value = 1\n')
    git(root, ['add', 'example.ts'])
    git(root, ['commit', '-m', 'initial'])
    await writeFile(join(root, 'example.ts'), 'const value = 2\n')

    const changes = await readGitChanges({ root })
    assert.equal(changes.length, 1)
    assert.equal(changes[0]?.path, 'example.ts')
    assert.equal(changes[0]?.kind, 'M')
    assert.match(changes[0]?.diff ?? '', /\+const value = 2/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('returns no changes outside a git repository', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-no-git-'))
  try {
    assert.deepEqual(await readGitChanges({ root }), [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('appends only changes made after the turn baseline', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-git-baseline-'))
  try {
    git(root, ['init'])
    git(root, ['config', 'user.email', 'agent@example.com'])
    git(root, ['config', 'user.name', 'Agent'])
    await writeFile(join(root, 'example.ts'), 'const value = 1\n')
    await writeFile(join(root, 'existing.ts'), 'const existing = 1\n')
    git(root, ['add', '.'])
    git(root, ['commit', '-m', 'initial'])
    await writeFile(join(root, 'existing.ts'), 'const existing = 2\n')
    const baseline = await readGitChanges({ root })
    await writeFile(join(root, 'example.ts'), 'const value = 2\n')
    await writeFile(join(root, 'created.ts'), 'export const created = true\n')
    const activities: ProviderActivity[] = []
    await appendWorkingTreeChanges({ root, activities, baseline })
    assert.equal(activities.length, 1)
    assert.equal(activities[0]?.kind, 'activity')
    const change = activities[0]?.kind === 'activity' ? activities[0] : undefined
    assert.deepEqual(
      change?.changes?.map((item) => item.path),
      ['example.ts', 'created.ts'],
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('includes changes the agent committed during the turn', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-git-commit-'))
  try {
    git(root, ['init'])
    git(root, ['config', 'user.email', 'agent@example.com'])
    git(root, ['config', 'user.name', 'Agent'])
    await writeFile(join(root, 'example.ts'), 'const value = 1\n')
    git(root, ['add', 'example.ts'])
    git(root, ['commit', '-m', 'initial'])
    const revision = await readGitRevision({ root })
    assert.ok(revision)
    await writeFile(join(root, 'example.ts'), 'const value = 2\n')
    git(root, ['add', 'example.ts'])
    git(root, ['commit', '-m', 'agent change'])

    const changes = await readGitChanges({ root, revision: revision! })
    assert.equal(changes.length, 1)
    assert.equal(changes[0]?.path, 'example.ts')
    assert.match(changes[0]?.diff ?? '', /\+const value = 2/)

    const activities: ProviderActivity[] = []
    await appendWorkingTreeChanges({
      root,
      activities,
      revision: revision!,
    })
    assert.equal(activities.length, 1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
