import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { access, lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'

import { featureWorktreePath } from '../src/core/features/featureWorktrees/featureWorktrees'
import {
  ensureAgentWorktree,
  featureAgentWorktreeBranch,
  featureAgentWorktreePath,
  removeAgentWorktree,
  worktreeSandboxDirectories,
} from '../src/core/agents/agentWorktrees/agentWorktrees'
import {
  createFeatureAgent,
  listFeatureAgents,
} from '../src/core/agents/featureAgents/featureAgents'
import { setFeatureAgentWorktree } from '../src/core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { getSourceControlStatus } from '../src/core/sourceControl/sourceControl'
import { resolveWorktreeRoot } from '../src/core/repositories/resolveWorktreeRoot/resolveWorktreeRoot'

import { createTempRepository } from './helpers/fixtures'

const execFileAsync = promisify(execFile)
const git = async (root: string, args: string[]): Promise<string> => {
  const { stdout } = await execFileAsync('git', ['-C', root, ...args])
  return stdout.trim()
}
const initGit = async (root: string): Promise<void> => {
  await git(root, ['init', '-q'])
  await git(root, ['config', 'user.email', 'tests@example.com'])
  await git(root, ['config', 'user.name', 'Agent Center Tests'])
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-qm', 'fixture'])
}
const exists = (path: string): Promise<boolean> =>
  access(path)
    .then(() => true)
    .catch(() => false)

test('creates an isolated worktree and branch per feature agent', async () => {
  const fixture = await createTempRepository()
  try {
    await initGit(fixture.root)
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Worktree agent', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Worktree agent')
    assert.ok(agent)
    const branch = featureAgentWorktreeBranch({
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    const worktree = await ensureAgentWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    assert.equal(worktree.isolated, true)
    assert.equal(worktree.branch, branch)
    assert.equal(
      worktree.path,
      featureAgentWorktreePath({
        root: fixture.root,
        featureId: fixture.featureId,
        agentId: agent.id,
      }),
    )
    assert.ok(await exists(join(worktree.path, '.git')))
    await writeFile(join(worktree.path, 'agent-output.txt'), 'isolated\n', 'utf8')
    assert.equal(await exists(join(fixture.root, 'agent-output.txt')), false)
    const status = await getSourceControlStatus({ root: worktree.path })
    assert.equal(status.isRepo, true)
    assert.equal(status.branch, branch)
    assert.ok(status.files.some((file) => file.path === 'agent-output.txt'))
    await setFeatureAgentWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
      worktreeBranch: branch,
    })
    const listed = await listFeatureAgents({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(
      listed.agents.find((candidate) => candidate.id === agent.id)?.worktreeBranch,
      branch,
    )
    await assert.rejects(
      () =>
        removeAgentWorktree({
          root: fixture.root,
          featureId: fixture.featureId,
          agentId: agent.id,
          branch,
        }),
      /uncommitted changes/,
    )
    assert.equal(await exists(worktree.path), true)
    const removed = await removeAgentWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
      branch,
      force: true,
    })
    assert.equal(removed.removed, true)
    assert.equal(await exists(worktree.path), false)
  } finally {
    await fixture.cleanup()
  }
})

test('returns the repository root when the workspace is not a git repository', async () => {
  const fixture = await createTempRepository()
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Plain agent', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Plain agent')
    assert.ok(agent)
    const worktree = await ensureAgentWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    assert.equal(worktree.isolated, false)
    assert.equal(worktree.path, fixture.root)
  } finally {
    await fixture.cleanup()
  }
})

test('resolveWorktreeRoot only reports a distinct checkout with a features directory', async () => {
  const fixture = await createTempRepository()
  try {
    assert.equal(
      resolveWorktreeRoot({ root: fixture.root, cwd: fixture.root }),
      undefined,
    )
    const other = join(fixture.root, 'other-checkout')
    await mkdir(join(other, 'features'), { recursive: true })
    assert.equal(
      resolveWorktreeRoot({ root: fixture.root, cwd: other }),
      realpathSync(other),
    )
    const configured = join(fixture.root, 'configured-checkout')
    await mkdir(configured, { recursive: true })
    await writeFile(
      join(configured, 'agent-center.config.ts'),
      `export default { features: { path: 'product/features' } }\n`,
    )
    assert.equal(
      resolveWorktreeRoot({ root: fixture.root, cwd: configured }),
      realpathSync(configured),
    )
    const plain = join(fixture.root, 'plain')
    await mkdir(plain, { recursive: true })
    assert.equal(resolveWorktreeRoot({ root: fixture.root, cwd: plain }), undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('grants the agent sandbox the git metadata its worktree cannot hold', async () => {
  const fixture = await createTempRepository()
  try {
    await initGit(fixture.root)
    await mkdir(join(fixture.root, 'node_modules'), { recursive: true })
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Sandbox agent', modelId: 'gpt-6.1-terra' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Sandbox agent')
    assert.ok(agent)
    const worktree = await ensureAgentWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    const pointer = (await readFile(join(worktree.path, '.git'), 'utf8'))
      .replace('gitdir:', '')
      .trim()
    const dependencies = await lstat(join(worktree.path, 'node_modules')).catch(
      () => null,
    )
    assert.ok(
      dependencies?.isSymbolicLink(),
      'the worktree links the canonical node_modules',
    )
    const directories = await worktreeSandboxDirectories({
      root: fixture.root,
      cwd: worktree.path,
    })
    assert.ok(
      directories.includes(pointer),
      'the linked worktree git directory is writable',
    )
    assert.ok(directories.includes(join(fixture.root, '.git', 'objects')))
    assert.ok(directories.includes(join(fixture.root, '.git', 'refs')))
    assert.ok(directories.includes(join(fixture.root, '.git', 'logs')))
    assert.deepEqual(
      await worktreeSandboxDirectories({ root: fixture.root, cwd: fixture.root }),
      [],
    )
  } finally {
    await fixture.cleanup()
  }
})

test('migrates an existing feature session to the feature checkout without replacing its session id', async () => {
  const fixture = await createTempRepository()
  try {
    await initGit(fixture.root)
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Existing session', modelId: 'gpt-6.1-terra' },
    })
    const summary = created.agents.find(
      (candidate) => candidate.name === 'Existing session',
    )
    assert.ok(summary)
    const { loadFeatureBundle } =
      await import('../src/core/features/loadFeatureBundle/loadFeatureBundle')
    const { readFeatureAgents } =
      await import('../src/core/agents/featureAgents/featureAgentStore/featureAgentStore')
    const { resolveAgentRuntimeRoot } =
      await import('../src/core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot')
    const bundle = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const agent = readFeatureAgents({ state: bundle.state }).agents.find(
      (candidate) => candidate.id === summary.id,
    )
    assert.ok(agent)
    const result = await resolveAgentRuntimeRoot({
      root: fixture.root,
      featureId: fixture.featureId,
      agent: { ...agent, threadId: 'existing-thread' },
    })
    assert.equal(
      result.root,
      featureWorktreePath({
        root: fixture.root,
        featureId: fixture.featureId,
      }),
    )
    assert.equal(result.agent.threadId, 'existing-thread')
    assert.equal(
      (
        await listFeatureAgents({ root: fixture.root, featureId: fixture.featureId })
      ).agents.find((candidate) => candidate.id === agent.id)?.worktreeBranch,
      result.agent.worktreeBranch,
    )
  } finally {
    await fixture.cleanup()
  }
})
