import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { ensureAgentWorktree } from '../src/core/agents/agentWorktrees/agentWorktrees'
import { createFeatureAgent } from '../src/core/agents/featureAgents/featureAgents'
import { setFeatureAgentWorktree } from '../src/core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { recordEvaluation } from '../src/core/evaluation/recordEvaluation/recordEvaluation'
import { integrateMainIntoWorktree } from '../src/core/features/integrateMainIntoWorktree/integrateMainIntoWorktree'
import { inspectMergeGate } from '../src/core/features/mergeGate/mergeGate'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { completeTask } from '../src/core/tasks/taskLifecycle/taskLifecycle'
import { verifyTask } from '../src/core/tasks/verifyTask/verifyTask'
import { startReview } from '../src/core/tasks/taskLifecycle/taskReview/taskReview'
import { claimTask } from '../src/core/tasks/taskLifecycle/taskClaims/taskClaims'
import { createTempRepository } from './helpers/fixtures'

function git(props: { root: string; args: string[] }): string {
  return execFileSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
  }).trim()
}

const setupRepository = async () => {
  const fixture = await createTempRepository()
  git({ root: fixture.root, args: ['init', '-b', 'main'] })
  git({ root: fixture.root, args: ['config', 'user.name', 'Test'] })
  git({ root: fixture.root, args: ['config', 'user.email', 'test@example.invalid'] })
  git({ root: fixture.root, args: ['add', '.'] })
  git({ root: fixture.root, args: ['commit', '-m', 'base'] })
  return fixture
}

test('integrates local main into a worktree branch and reports what blocked it', async () => {
  const fixture = await setupRepository()
  try {
    git({ root: fixture.root, args: ['checkout', '-b', 'work'] })
    await writeFile(join(fixture.root, 'branch.txt'), 'branch work')
    git({ root: fixture.root, args: ['add', 'branch.txt'] })
    git({ root: fixture.root, args: ['commit', '-m', 'branch work'] })
    git({ root: fixture.root, args: ['checkout', 'main'] })
    await writeFile(join(fixture.root, 'main.txt'), 'main work')
    git({ root: fixture.root, args: ['add', 'main.txt'] })
    git({ root: fixture.root, args: ['commit', '-m', 'main work'] })
    git({ root: fixture.root, args: ['checkout', 'work'] })

    const integrated = await integrateMainIntoWorktree({
      root: fixture.root,
      worktree: fixture.root,
    })
    assert.equal(integrated.integrated, true)
    assert.equal(integrated.blocked, false)
    assert.equal(
      git({
        root: fixture.root,
        args: ['merge-base', '--is-ancestor', 'refs/heads/main', 'HEAD'],
      }),
      '',
    )
    const already = await integrateMainIntoWorktree({
      root: fixture.root,
      worktree: fixture.root,
    })
    assert.equal(already.integrated, false)
    assert.match(already.reason, /already included/)

    await writeFile(join(fixture.root, 'uncommitted.txt'), 'dirty')
    const dirty = await integrateMainIntoWorktree({
      root: fixture.root,
      worktree: fixture.root,
    })
    assert.equal(dirty.blocked, true)
    assert.match(dirty.reason, /uncommitted changes/)
    git({ root: fixture.root, args: ['checkout', '--', '.'] })
    await rm(join(fixture.root, 'uncommitted.txt'))
  } finally {
    await fixture.cleanup()
  }
})

test('a conflicted local main blocks integration and leaves no merge in progress', async () => {
  const fixture = await setupRepository()
  try {
    await writeFile(join(fixture.root, 'shared.txt'), 'base')
    git({ root: fixture.root, args: ['add', 'shared.txt'] })
    git({ root: fixture.root, args: ['commit', '-m', 'shared base'] })
    git({ root: fixture.root, args: ['checkout', '-b', 'work'] })
    await writeFile(join(fixture.root, 'shared.txt'), 'branch')
    git({ root: fixture.root, args: ['commit', '-am', 'branch edit'] })
    git({ root: fixture.root, args: ['checkout', 'main'] })
    await writeFile(join(fixture.root, 'shared.txt'), 'main')
    git({ root: fixture.root, args: ['commit', '-am', 'main edit'] })
    git({ root: fixture.root, args: ['checkout', 'work'] })
    const result = await integrateMainIntoWorktree({
      root: fixture.root,
      worktree: fixture.root,
    })
    assert.equal(result.blocked, true)
    assert.match(result.reason, /does not merge cleanly/)
    assert.throws(() =>
      git({ root: fixture.root, args: ['rev-parse', '--verify', 'MERGE_HEAD'] }),
    )
  } finally {
    await fixture.cleanup()
  }
})

test('verification records a revision that already contains local main', async () => {
  const fixture = await setupRepository()
  try {
    const view = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Agent 1' },
    })
    const agentId = view.agents.at(-1)!.id
    const worktree = await ensureAgentWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId,
    })
    await setFeatureAgentWorktree({
      root: fixture.root,
      featureId: fixture.featureId,
      agentId,
      worktreeBranch: worktree.branch!,
    })
    await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'implementer',
      session: 's1',
      root: fixture.root,
    })
    await mkdir(join(worktree.path, 'src'), { recursive: true })
    await writeFile(join(worktree.path, 'src/workflow.ts'), 'verified work')
    git({ root: worktree.path, args: ['add', 'src/workflow.ts'] })
    git({ root: worktree.path, args: ['commit', '-m', 'implement T-01'] })
    await writeFile(join(fixture.root, 'release-notes.md'), 'main moved after the claim')
    git({ root: fixture.root, args: ['add', 'release-notes.md'] })
    git({ root: fixture.root, args: ['commit', '-m', 'unrelated main work'] })
    await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'implementer',
      session: 's1',
      root: fixture.root,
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
    const verified = await verifyTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      reviewer: 'reviewer',
      root: fixture.root,
      worktreeRoot: worktree.path,
    })
    const revision = verified.taskState.verifiedRevision
    assert.ok(revision)
    assert.equal(
      git({
        root: fixture.root,
        args: ['merge-base', '--is-ancestor', 'refs/heads/main', revision],
      }),
      '',
    )
    git({
      root: fixture.root,
      args: ['merge', '--ff-only', verified.taskState.verifiedRevision!],
    })
    const bundle = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const gate = await inspectMergeGate({
      root: fixture.root,
      feature: bundle.feature,
      state: bundle.state,
      planVersion: fixture.planVersion,
    })
    assert.equal(gate.status, 'merged')
  } finally {
    await fixture.cleanup()
  }
})
