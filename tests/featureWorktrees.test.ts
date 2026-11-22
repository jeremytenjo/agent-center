import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'

import { resolveAgentRuntimeRoot } from '../src/core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'
import {
  featureAgentWorktreePath,
  worktreeSandboxDirectories,
} from '../src/core/agents/agentWorktrees/agentWorktrees'
import { createFeatureAgent } from '../src/core/agents/featureAgents/featureAgents'
import { createFeatureDraft } from '../src/core/features/createFeatureDraft/createFeatureDraft'
import {
  ensureFeatureWorktree,
  featureWorktreeBranch,
  featureWorktreeExists,
  featureWorktreePath,
} from '../src/core/features/featureWorktrees/featureWorktrees'
import {
  readWorkspaceSettings,
  writeWorkspaceSettings,
} from '../src/core/repositories/workspaceSettings/workspaceSettings'

import { createTempRepository } from './helpers/fixtures'

const execFileAsync = promisify(execFile)
const git = async (root: string, args: string[]): Promise<string> => {
  const { stdout } = await execFileAsync('git', ['-C', root, ...args])
  return stdout.trim()
}
const initGit = async (root: string): Promise<void> => {
  await git(root, ['init', '-q'])
  await git(root, ['config', 'user.email', 'tests@example.com'])
  await git(root, ['config', 'user.name', 'Feature Manager Tests'])
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-qm', 'fixture'])
}
const exists = (path: string): Promise<boolean> =>
  access(path)
    .then(() => true)
    .catch(() => false)

test('a feature branch lives beside its agents and keeps its own checkout', async () => {
  const fixture = await createTempRepository()
  try {
    await initGit(fixture.root)
    await mkdir(join(fixture.root, 'node_modules'), { recursive: true })

    const created = await ensureFeatureWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(created.isolated, true)
    assert.equal(created.created, true)
    assert.equal(created.branch, `fm/${fixture.featureId}/feature`)
    assert.equal(
      created.path,
      featureWorktreePath({ root: fixture.root, featureId: fixture.featureId }),
    )
    assert.ok(await exists(join(created.path, 'features', fixture.featureId)))
    assert.ok((await readFile(join(created.path, '.git'), 'utf8')).startsWith('gitdir:'))

    const again = await ensureFeatureWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(again.created, false)

    const registered = await git(fixture.root, ['worktree', 'list', '--porcelain'])
    assert.match(registered, /refs\/heads\/fm\/sample-feature\/feature/)
    assert.ok(
      registered.includes(
        join('.feature-manager', 'worktrees', fixture.featureId, 'feature'),
      ),
    )
    // Agent branches can coexist in the same ref namespace.
    await git(fixture.root, [
      'worktree',
      'add',
      '-b',
      `fm/${fixture.featureId}/agent-example`,
      join(
        fixture.root,
        '.feature-manager',
        'worktrees',
        fixture.featureId,
        'agent-example',
      ),
    ])
    assert.equal(
      (await git(fixture.root, ['branch', '--list', `fm/${fixture.featureId}/feature`]))
        .length > 0,
      true,
    )

    // The checkout is a normal worktree for sandbox and CLI purposes.
    const directories = await worktreeSandboxDirectories({
      root: fixture.root,
      cwd: created.path,
    })
    assert.ok(directories.includes(join(fixture.root, '.git', 'objects')))
  } finally {
    await fixture.cleanup()
  }
})

test('a feature without git still drafts, and an opted-out workspace cuts no branch', async () => {
  const fixture = await createTempRepository()
  try {
    const plain = await ensureFeatureWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(plain.isolated, false)

    const draft = await createFeatureDraft({
      root: fixture.root,
      title: 'No repository yet',
    })
    assert.equal(
      await featureWorktreeExists({ root: fixture.root, featureId: draft.featureId }),
      false,
    )

    await initGit(fixture.root)
    const withBranch = await createFeatureDraft({
      root: fixture.root,
      title: 'Gets a branch',
    })
    assert.equal(
      await featureWorktreeExists({
        root: fixture.root,
        featureId: withBranch.featureId,
      }),
      true,
    )

    await writeWorkspaceSettings({ root: fixture.root, featureBranches: false })
    assert.equal(
      (await readWorkspaceSettings({ root: fixture.root })).featureBranches,
      false,
    )
    const optedOut = await createFeatureDraft({
      root: fixture.root,
      title: 'Skips the branch',
    })
    assert.equal(
      await featureWorktreeExists({ root: fixture.root, featureId: optedOut.featureId }),
      false,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('agents share the feature checkout until the workspace opts into per-agent worktrees', async () => {
  const fixture = await createTempRepository()
  try {
    await initGit(fixture.root)
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Shared agent', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Shared agent')
    assert.ok(agent)

    const shared = await resolveAgentRuntimeRoot({
      root: fixture.root,
      featureId: fixture.featureId,
      agent,
    })
    assert.equal(
      shared.root,
      featureWorktreePath({ root: fixture.root, featureId: fixture.featureId }),
    )
    assert.equal(shared.agent.worktreeBranch, undefined)

    await writeWorkspaceSettings({ root: fixture.root, agentWorktrees: true })
    const isolated = await resolveAgentRuntimeRoot({
      root: fixture.root,
      featureId: fixture.featureId,
      agent,
    })
    assert.equal(
      isolated.root,
      featureAgentWorktreePath({
        root: fixture.root,
        featureId: fixture.featureId,
        agentId: agent.id,
      }),
    )
    assert.equal(isolated.agent.worktreeBranch, `fm/${fixture.featureId}/${agent.id}`)
    // The agent branch is stacked on the feature branch, not on main.
    assert.equal(
      await git(fixture.root, ['rev-parse', isolated.agent.worktreeBranch as string]),
      await git(fixture.root, [
        'rev-parse',
        featureWorktreeBranch({ featureId: fixture.featureId }),
      ]),
    )
  } finally {
    await fixture.cleanup()
  }
})
