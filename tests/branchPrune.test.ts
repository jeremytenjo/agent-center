import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { ensureAgentWorktree } from '../src/core/agents/agentWorktrees/agentWorktrees'
import { createFeatureAgent } from '../src/core/agents/featureAgents/featureAgents'
import { setFeatureAgentWorktree } from '../src/core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { readFeatureAgents } from '../src/core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { resolveAgentRuntimeRoot } from '../src/core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'
import { recordEvaluation } from '../src/core/evaluation/recordEvaluation/recordEvaluation'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { pruneMergedWorktrees } from '../src/core/repositories/pruneMergedWorktrees/pruneMergedWorktrees'
import { completeTask } from '../src/core/tasks/taskLifecycle/taskLifecycle'
import { verifyTask } from '../src/core/tasks/verifyTask/verifyTask'
import { startReview } from '../src/core/tasks/taskLifecycle/taskReview/taskReview'
import { claimTask } from '../src/core/tasks/taskLifecycle/taskClaims/taskClaims'
import { runCli } from '../src/cli/runCli/runCli'
import { createTempRepository } from './helpers/fixtures'

function git(props: { root: string; args: string[] }): string {
  return execFileSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
  }).trim()
}

const branchExists = (props: { root: string; branch: string }): boolean =>
  git({ root: props.root, args: ['branch', '--list', props.branch] }).length > 0

const exists = async (path: string): Promise<boolean> =>
  access(path)
    .then(() => true)
    .catch(() => false)

const createFeatureFixture = async () => {
  const fixture = await createTempRepository()
  const root = fixture.root
  await mutateFeatureState({
    featureId: fixture.featureId,
    stateFile: fixture.stateFile,
    mutate: (state) => ({
      state: {
        ...state,
        sectionApprovals: (
          ['summary', 'flow', 'architecture', 'tasks', 'evals'] as const
        ).map((section) => ({
          section,
          planVersion: fixture.planVersion,
          approvedBy: 'tester',
          approvedAt: new Date().toISOString(),
          actor: 'human' as const,
        })),
      },
      result: true,
    }),
  })
  git({ root, args: ['init', '-b', 'main'] })
  git({ root, args: ['config', 'user.name', 'Test'] })
  git({ root, args: ['config', 'user.email', 'test@example.invalid'] })
  git({ root, args: ['add', '.'] })
  git({ root, args: ['commit', '-m', 'base'] })
  const view = await createFeatureAgent({
    root,
    featureId: fixture.featureId,
    input: { name: 'Agent 1' },
  })
  const agentId = view.agents.at(-1)!.id
  const worktree = await ensureAgentWorktree({
    root,
    featureId: fixture.featureId,
    agentId,
  })
  const branch = worktree.branch!
  await setFeatureAgentWorktree({
    root,
    featureId: fixture.featureId,
    agentId,
    worktreeBranch: branch,
  })
  await claimTask({
    feature: fixture.feature,
    stateFile: fixture.stateFile,
    planVersion: fixture.planVersion,
    taskId: 'T-01',
    agent: 'implementer',
    session: 's1',
    root,
  })
  await mkdir(join(worktree.path, 'src'), { recursive: true })
  await writeFile(join(worktree.path, 'src/workflow.ts'), 'verified work')
  git({ root: worktree.path, args: ['add', 'src/workflow.ts'] })
  git({ root: worktree.path, args: ['commit', '-m', 'implement T-01'] })
  await completeTask({
    feature: fixture.feature,
    stateFile: fixture.stateFile,
    planVersion: fixture.planVersion,
    taskId: 'T-01',
    agent: 'implementer',
    session: 's1',
    root,
    worktreeRoot: worktree.path,
  })
  await startReview({
    feature: fixture.feature,
    stateFile: fixture.stateFile,
    taskId: 'T-01',
    reviewer: 'reviewer',
  })
  await recordEvaluation({
    feature: fixture.feature,
    stateFile: fixture.stateFile,
    planVersion: fixture.planVersion,
    evaluationId: 'E-01',
    result: 'pass',
    evaluatedBy: 'reviewer',
  })
  await verifyTask({
    feature: fixture.feature,
    stateFile: fixture.stateFile,
    planVersion: fixture.planVersion,
    taskId: 'T-01',
    reviewer: 'reviewer',
    root,
    worktreeRoot: worktree.path,
  })
  const merge = (): void => {
    git({ root, args: ['merge', '--ff-only', branch] })
  }
  return { fixture, root, agentId, branch, worktreePath: worktree.path, merge }
}

test('keeps the worktree until the verified work is merged into main, then removes it', async () => {
  const setup = await createFeatureFixture()
  try {
    const unmerged = await pruneMergedWorktrees({ root: setup.root })
    assert.equal(unmerged.entries.length, 1)
    assert.equal(unmerged.entries[0]!.outcome, 'kept')
    assert.match(unmerged.entries[0]!.reason, /not been merged into local main/)
    assert.equal(branchExists({ root: setup.root, branch: setup.branch }), true)

    setup.merge()
    const mergedGate = await runCli({
      argv: ['feature', 'list', '--json', '--root', setup.root],
      cwd: setup.root,
    })
    assert.equal(JSON.parse(mergedGate.stdout).features[0].merge.status, 'merged')
    const dryRun = await pruneMergedWorktrees({ root: setup.root, dryRun: true })
    assert.equal(dryRun.entries[0]!.outcome, 'would_remove')
    assert.equal(branchExists({ root: setup.root, branch: setup.branch }), true)
    assert.equal(await exists(setup.worktreePath), true)

    const merged = await pruneMergedWorktrees({ root: setup.root })
    assert.equal(merged.entries[0]!.outcome, 'removed')
    assert.equal(branchExists({ root: setup.root, branch: setup.branch }), false)
    assert.equal(await exists(setup.worktreePath), false)
  } finally {
    await setup.fixture.cleanup()
  }
})

test('keeps a merged feature worktree that still has uncommitted changes', async () => {
  const setup = await createFeatureFixture()
  try {
    setup.merge()
    await writeFile(join(setup.worktreePath, 'uncommitted.md'), 'not committed')
    const result = await pruneMergedWorktrees({ root: setup.root })
    assert.equal(result.entries[0]!.outcome, 'kept')
    assert.match(result.entries[0]!.reason, /uncommitted changes/)
    assert.equal(branchExists({ root: setup.root, branch: setup.branch }), true)
    assert.equal(await exists(setup.worktreePath), true)
  } finally {
    await setup.fixture.cleanup()
  }
})

test('keeps a merged feature worktree whose branch holds commits outside main', async () => {
  const setup = await createFeatureFixture()
  try {
    setup.merge()
    await writeFile(join(setup.worktreePath, 'after-merge.md'), 'not merged')
    git({ root: setup.worktreePath, args: ['add', 'after-merge.md'] })
    git({ root: setup.worktreePath, args: ['commit', '-m', 'work after merge'] })
    const result = await pruneMergedWorktrees({ root: setup.root })
    assert.equal(result.entries[0]!.outcome, 'kept')
    assert.match(result.entries[0]!.reason, /not merged into main/)
    assert.equal(branchExists({ root: setup.root, branch: setup.branch }), true)
  } finally {
    await setup.fixture.cleanup()
  }
})

test('scopes pruning to one feature and rejects an unknown feature', async () => {
  const setup = await createFeatureFixture()
  try {
    setup.merge()
    await assert.rejects(
      () => pruneMergedWorktrees({ root: setup.root, featureId: 'missing-feature' }),
      (error: unknown) => (error as { code?: string }).code === 'E_FEATURE_NOT_FOUND',
    )
    const scoped = await pruneMergedWorktrees({
      root: setup.root,
      featureId: setup.fixture.featureId,
    })
    assert.equal(scoped.entries.length, 1)
    assert.equal(scoped.entries[0]!.outcome, 'removed')
  } finally {
    await setup.fixture.cleanup()
  }
})

test('the CLI exposes prune with a dry run and JSON output', async () => {
  const setup = await createFeatureFixture()
  try {
    setup.merge()
    const dry = await runCli({
      argv: ['branch', 'prune', '--dry-run', '--json', '--root', setup.root],
      cwd: setup.root,
    })
    assert.equal(dry.exitCode, 0)
    const body = JSON.parse(dry.stdout)
    assert.equal(body.dryRun, true)
    assert.equal(body.entries[0].outcome, 'would_remove')
    assert.equal(branchExists({ root: setup.root, branch: setup.branch }), true)

    const real = await runCli({
      argv: ['branch', 'prune', '--json', '--root', setup.root],
      cwd: setup.root,
    })
    assert.equal(real.exitCode, 0)
    assert.equal(JSON.parse(real.stdout).entries[0].outcome, 'removed')
  } finally {
    await setup.fixture.cleanup()
  }
})

test('a pruned workspace is not recreated on the next run', async () => {
  const setup = await createFeatureFixture()
  try {
    setup.merge()
    const pruned = await pruneMergedWorktrees({ root: setup.root })
    assert.equal(pruned.entries[0]!.outcome, 'removed')
    const bundle = await loadFeatureBundle({
      root: setup.root,
      featureId: setup.fixture.featureId,
    })
    const agent = readFeatureAgents({ state: bundle.state }).agents.find(
      (candidate) => candidate.id === setup.agentId,
    )
    assert.ok(agent)
    assert.equal(agent.worktreeBranch, undefined)
    assert.ok(agent.worktreePrunedAt)
    const runtime = await resolveAgentRuntimeRoot({
      root: setup.root,
      featureId: setup.fixture.featureId,
      agent,
    })
    assert.equal(runtime.root, setup.root)
    assert.equal(await exists(setup.worktreePath), false)
  } finally {
    await setup.fixture.cleanup()
  }
})
