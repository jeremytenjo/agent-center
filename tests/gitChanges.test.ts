import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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

test('leaves Agent Center state files out of the response card', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-git-changes-'))
  try {
    git(root, ['init'])
    git(root, ['config', 'user.email', 'agent@example.com'])
    git(root, ['config', 'user.name', 'Agent'])
    await writeFile(join(root, 'example.ts'), 'const value = 1\n')
    git(root, ['add', 'example.ts'])
    git(root, ['commit', '-m', 'initial'])
    await writeFile(join(root, 'example.ts'), 'const value = 2\n')
    await mkdir(join(root, '.agent-center', 'conversations'), {
      recursive: true,
    })
    await writeFile(join(root, '.agent-center', 'conversations', 'a.json'), '{}\n')
    await mkdir(join(root, 'features', 'f-1', '.agent-center'), {
      recursive: true,
    })
    await writeFile(join(root, 'features', 'f-1', '.agent-center', 'state.json'), '{}\n')

    const changes = await readGitChanges({ root })
    assert.deepEqual(
      changes.map((change) => change.path),
      ['example.ts'],
    )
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

test('replaces provider file-change items with the complete turn summary', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-git-replace-'))
  try {
    git(root, ['init'])
    git(root, ['config', 'user.email', 'agent@example.com'])
    git(root, ['config', 'user.name', 'Agent'])
    await writeFile(join(root, 'example.ts'), 'const value = 1\n')
    git(root, ['add', 'example.ts'])
    git(root, ['commit', '-m', 'initial'])
    const baseline = await readGitChanges({ root })
    await writeFile(join(root, 'example.ts'), 'const value = 2\n')
    const activities: ProviderActivity[] = [
      {
        kind: 'activity',
        id: 'provider-change',
        type: 'fileChange',
        status: 'completed',
        changes: [{ path: 'example.ts', diff: 'stale provider diff' }],
      },
      {
        kind: 'activity',
        id: 'command',
        type: 'commandExecution',
        status: 'completed',
        command: 'true',
      },
    ]
    await appendWorkingTreeChanges({ root, activities, baseline })
    const fileChanges = activities.filter(
      (activity) => activity.kind === 'activity' && activity.type === 'fileChange',
    )
    assert.equal(fileChanges.length, 1)
    assert.match(
      fileChanges[0]?.kind === 'activity'
        ? (fileChanges[0].changes?.[0]?.diff ?? '')
        : '',
      /\+const value = 2/,
    )
    assert.equal(activities.length, 2)
    assert.ok(
      activities.some(
        (activity) =>
          activity.kind === 'activity' && activity.type === 'commandExecution',
      ),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('keeps provider file-change items when git has no summary', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-git-provider-noise-'))
  try {
    git(root, ['init'])
    git(root, ['config', 'user.email', 'agent@example.com'])
    git(root, ['config', 'user.name', 'Agent'])
    await writeFile(join(root, 'example.ts'), 'const value = 1\n')
    git(root, ['add', '.'])
    git(root, ['commit', '-m', 'initial'])
    const activities: ProviderActivity[] = [
      {
        kind: 'activity',
        id: 'provider-change',
        type: 'fileChange',
        status: 'completed',
        changes: [{ path: 'example.ts', diff: '+provider' }],
      },
    ]
    await appendWorkingTreeChanges({ root, activities, baseline: [] })
    assert.equal(activities.length, 1)
    assert.equal(
      activities[0]?.kind === 'activity' ? activities[0].type : '',
      'fileChange',
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the response card includes files the agent edited in another repository', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-center-git-changes-'))
  const project = join(base, 'project')
  const other = join(base, 'other-repo')
  try {
    for (const root of [project, other]) {
      await mkdir(root, { recursive: true })
      git(root, ['init'])
      git(root, ['config', 'user.email', 'agent@example.com'])
      git(root, ['config', 'user.name', 'Agent'])
      await writeFile(join(root, 'example.ts'), 'const value = 1\n')
      git(root, ['add', 'example.ts'])
      git(root, ['commit', '-m', 'initial'])
    }
    await writeFile(join(other, 'example.ts'), 'const value = 2\n')
    await writeFile(join(other, 'added.ts'), 'export {}\n')
    const edit = (
      id: string,
      file_path: string,
      status = 'completed',
    ): ProviderActivity => ({
      kind: 'activity',
      id,
      type: 'mcpToolCall',
      tool: id.startsWith('w') ? 'Write' : 'Edit',
      arguments: { file_path },
      status,
    })
    const activities: ProviderActivity[] = [
      edit('e1', join(other, 'example.ts')),
      edit('w1', join(other, 'added.ts')),
      edit('e2', join(project, 'example.ts')),
      edit('e3', join(other, 'missing.ts'), 'failed'),
    ]

    await appendWorkingTreeChanges({ root: project, activities })

    const card = activities.find(
      (activity) => activity.kind === 'activity' && activity.type === 'fileChange',
    )
    assert.ok(card?.kind === 'activity')
    assert.deepEqual(
      card.changes?.map((change) => [change.path, change.kind]),
      [
        ['other-repo/example.ts', 'M'],
        ['other-repo/added.ts', 'A'],
      ],
    )
    assert.match(card.changes?.[0]?.diff ?? '', /\+const value = 2/)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
