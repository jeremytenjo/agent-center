import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  captureVerifiedRevision,
  inspectMergeGate,
} from '../src/core/features/mergeGate/mergeGate'
import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { createTempRepository } from './helpers/fixtures'

function git(props: { root: string; args: string[] }): string {
  return execFileSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
  }).trim()
}

test('requires committed current-plan evidence on main and refuses ambiguous or changed work', async () => {
  const fixture = await createTempRepository()
  const root = await mkdtemp(join(tmpdir(), 'feature-merge-gate-'))
  try {
    git({ root, args: ['init', '-b', 'main'] })
    git({ root, args: ['config', 'user.name', 'Test'] })
    git({ root, args: ['config', 'user.email', 'test@example.invalid'] })
    await writeFile(join(root, 'README'), 'base')
    git({ root, args: ['add', 'README'] })
    git({ root, args: ['commit', '-m', 'base'] })
    const baseRevision = git({ root, args: ['rev-parse', 'HEAD'] })
    git({ root, args: ['checkout', '-b', 'feature'] })
    const task = fixture.feature.tasks[0]!
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const withTask = {
      ...state,
      tasks: {
        ...state.tasks,
        [task.id]: {
          status: 'verified' as const,
          updatedAt: new Date().toISOString(),
          planVersion: fixture.planVersion,
          history: [],
        },
      },
    }
    const inspect = (next = withTask) =>
      inspectMergeGate({
        root,
        feature: fixture.feature,
        state: next,
        planVersion: fixture.planVersion,
      })
    assert.equal(
      captureVerifiedRevision({ root, task, baseRevision }).revision,
      undefined,
    )
    assert.equal((await inspect()).status, 'unknown')
    await mkdir(join(root, 'src'))
    await writeFile(join(root, 'src/workflow.ts'), 'feature')
    assert.equal(
      captureVerifiedRevision({ root, task, baseRevision }).revision,
      undefined,
    )
    git({ root, args: ['add', 'src/workflow.ts'] })
    git({ root, args: ['commit', '-m', 'feature'] })
    const revision = captureVerifiedRevision({ root, task, baseRevision }).revision
    assert.ok(revision)
    const verified = {
      ...withTask,
      tasks: {
        ...withTask.tasks,
        [task.id]: { ...withTask.tasks[task.id]!, verifiedRevision: revision },
      },
    }
    assert.equal((await inspect(verified)).status, 'unmerged')
    assert.equal(
      (
        await inspect({
          ...verified,
          tasks: {
            ...verified.tasks,
            [task.id]: { ...verified.tasks[task.id]!, planVersion: 'old' },
          },
        })
      ).status,
      'unknown',
    )
    git({ root, args: ['checkout', 'main'] })
    git({ root, args: ['merge', '--ff-only', 'feature'] })
    assert.equal((await inspect(verified)).status, 'merged')
    await writeFile(join(root, 'src/workflow.ts'), 'changed after review')
    assert.equal((await inspect(verified)).status, 'unknown')
    git({ root, args: ['add', 'src/workflow.ts'] })
    git({ root, args: ['commit', '-m', 'change reviewed file'] })
    assert.equal((await inspect(verified)).status, 'unknown')
    git({ root, args: ['checkout', '-b', 'other'] })
    git({ root, args: ['branch', '-D', 'main'] })
    assert.match((await inspect(verified)).reason, /main is unavailable/)
  } finally {
    await fixture.cleanup()
    await rm(root, { recursive: true, force: true })
  }
})

test('verification records committed revision and shared views update after merge', async () => {
  const { claimTask, recoverStaleClaims } =
    await import('../src/core/tasks/taskLifecycle/taskClaims/taskClaims')
  const { completeTask } = await import('../src/core/tasks/taskLifecycle/taskLifecycle')
  const { reopenTask, startReview } =
    await import('../src/core/tasks/taskLifecycle/taskReview/taskReview')
  const { verifyTask } = await import('../src/core/tasks/verifyTask/verifyTask')
  const { recordEvaluation } =
    await import('../src/core/evaluation/recordEvaluation/recordEvaluation')
  const { mutateFeatureState } =
    await import('../src/core/repositories/stateRepository/stateRepository')
  const { loadFeatureDetail } =
    await import('../src/core/features/loadFeatureDetail/loadFeatureDetail')
  const { listFeatures } = await import('../src/core/features/listFeatures/listFeatures')
  const { runCli } = await import('../src/cli/runCli/runCli')
  const { createAgentCenterServer } = await import('../src/mcp/createServer/createServer')
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
  const fixture = await createTempRepository()
  try {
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
    git({ root: fixture.root, args: ['init', '-b', 'main'] })
    git({ root: fixture.root, args: ['config', 'user.name', 'Test'] })
    git({ root: fixture.root, args: ['config', 'user.email', 'test@example.invalid'] })
    git({ root: fixture.root, args: ['add', '.'] })
    git({ root: fixture.root, args: ['commit', '-m', 'base'] })
    git({ root: fixture.root, args: ['checkout', '-b', 'feature'] })
    await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'implementer',
      session: 's',
      root: fixture.root,
    })
    await mkdir(join(fixture.root, 'src'), { recursive: true })
    await writeFile(join(fixture.root, 'src/workflow.ts'), 'verified work')
    git({ root: fixture.root, args: ['add', 'src/workflow.ts'] })
    git({ root: fixture.root, args: ['commit', '-m', 'feature'] })
    await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'implementer',
      session: 's',
      root: fixture.root,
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
    const result = await verifyTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      reviewer: 'reviewer',
      root: fixture.root,
    })
    assert.equal(
      result.taskState.verifiedRevision,
      git({ root: fixture.root, args: ['rev-parse', 'HEAD'] }),
    )
    await reopenTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      taskId: 'T-01',
      actor: 'owner',
      reason: 'Review the existing implementation again.',
    })
    await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'implementer',
      session: 's2',
      root: fixture.root,
    })
    await recoverStaleClaims({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      olderThanMinutes: 5,
      agent: 'owner',
      now: new Date(Date.now() + 10 * 60_000).toISOString(),
    })
    await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'implementer',
      session: 's3',
      root: fixture.root,
    })
    await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'implementer',
      session: 's3',
      root: fixture.root,
    })
    await startReview({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      taskId: 'T-01',
      reviewer: 'reviewer',
    })
    const rereviewed = await verifyTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      reviewer: 'reviewer',
      root: fixture.root,
    })
    assert.equal(rereviewed.taskState.verifiedRevision, result.taskState.verifiedRevision)
    const unmerged = await loadFeatureDetail({
      root: fixture.root,
      featureId: fixture.featureId,
      includeRepository: false,
    })
    assert.equal(unmerged.detail.summary.status, 'verified')
    assert.equal(unmerged.detail.summary.merge.status, 'unmerged')
    assert.match(
      unmerged.detail.summary.blockers.at(-1)?.message ?? '',
      /not been merged/,
    )
    const cli = await runCli({
      argv: ['feature', 'list', '--json', '--root', fixture.root],
      cwd: fixture.root,
    })
    assert.equal(JSON.parse(cli.stdout).features[0].status, 'verified')
    const { server } = await createAgentCenterServer({ root: fixture.root })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    const client = new Client({ name: 'merge-gate-test', version: '1' })
    await client.connect(clientTransport)
    try {
      const response = await client.callTool({ name: 'feature_list', arguments: {} })
      const body = JSON.parse(
        (response.content as { type: string; text: string }[]).find(
          (item) => item.type === 'text',
        )!.text,
      )
      assert.equal(body.features[0].status, 'verified')
      assert.equal(body.features[0].merge.status, 'unmerged')
    } finally {
      await client.close()
      await server.close()
    }
    git({ root: fixture.root, args: ['checkout', 'main'] })
    git({ root: fixture.root, args: ['merge', '--ff-only', 'feature'] })
    const merged = await listFeatures({ root: fixture.root })
    assert.equal(merged.features[0]?.status, 'completed')
    assert.equal(merged.features[0]?.merge.status, 'merged')
  } finally {
    await fixture.cleanup()
  }
})

test('status badge labels verified work as awaiting merge', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { StatusBadge } = await import('../src/components/ui/Ui')
  const html = renderToStaticMarkup(createElement(StatusBadge, { status: 'verified' }))
  assert.match(html, /Verified, awaiting merge/)
  assert.match(html, /merge its verified revision into local main/i)
})

test('checks a verified feature revision from a separate worktree', async () => {
  const fixture = await createTempRepository()
  const root = await mkdtemp(join(tmpdir(), 'feature-merge-main-'))
  const second = `${root}-worktree`
  try {
    git({ root, args: ['init', '-b', 'main'] })
    git({ root, args: ['config', 'user.name', 'Test'] })
    git({ root, args: ['config', 'user.email', 'test@example.invalid'] })
    await writeFile(join(root, 'README'), 'base')
    git({ root, args: ['add', 'README'] })
    git({ root, args: ['commit', '-m', 'base'] })
    const baseRevision = git({ root, args: ['rev-parse', 'HEAD'] })
    git({ root, args: ['worktree', 'add', '-b', 'feature', second] })
    const task = fixture.feature.tasks[0]!
    await mkdir(join(second, 'src'))
    await writeFile(join(second, 'src/workflow.ts'), 'worktree feature')
    git({ root: second, args: ['add', 'src/workflow.ts'] })
    git({ root: second, args: ['commit', '-m', 'feature'] })
    const revision = captureVerifiedRevision({
      root: second,
      task,
      baseRevision,
    }).revision
    assert.ok(revision)
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const verified = {
      ...state,
      tasks: {
        ...state.tasks,
        [task.id]: {
          status: 'verified' as const,
          updatedAt: new Date().toISOString(),
          planVersion: fixture.planVersion,
          verifiedRevision: revision,
          history: [],
        },
      },
    }
    assert.equal(
      (
        await inspectMergeGate({
          root,
          feature: fixture.feature,
          state: verified,
          planVersion: fixture.planVersion,
        })
      ).status,
      'unmerged',
    )
    git({ root, args: ['merge', '--ff-only', 'feature'] })
    assert.equal(
      (
        await inspectMergeGate({
          root,
          feature: fixture.feature,
          state: verified,
          planVersion: fixture.planVersion,
        })
      ).status,
      'merged',
    )
  } finally {
    await fixture.cleanup()
    await rm(second, { recursive: true, force: true })
    await rm(root, { recursive: true, force: true })
  }
})
