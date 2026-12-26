import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { AgentCenterError } from '../src/core/errors/AgentCenterError'
import { resolveGitIdentity } from '../src/core/repositories/resolveGitIdentity/resolveGitIdentity'
import { deriveTaskRisk } from '../src/core/tasks/deriveTaskRisk/deriveTaskRisk'
import { featureDefinitionSchema } from '../src/schemas/feature.schema'
import { recordEvaluation } from '../src/core/evaluation/recordEvaluation/recordEvaluation'
import { completeTask } from '../src/core/tasks/taskLifecycle/taskLifecycle'
import { verifyTask } from '../src/core/tasks/verifyTask/verifyTask'
import { startReview } from '../src/core/tasks/taskLifecycle/taskReview/taskReview'
import { claimTask } from '../src/core/tasks/taskLifecycle/taskClaims/taskClaims'

import {
  baseFeatureInput,
  createTempRepository,
  writeProjectConfig,
} from './helpers/fixtures'

test('resolves the default reviewer from git identity', async () => {
  const fixture = await createTempRepository()
  try {
    initGit({ root: fixture.root })
    execFileSync('git', ['config', 'user.name', 'test-handle'], { cwd: fixture.root })
    execFileSync('git', ['config', 'user.email', 'test@example.com'], {
      cwd: fixture.root,
    })
    const { identity } = resolveGitIdentity({ root: fixture.root })
    assert.equal(identity.handle, 'test-handle')
  } finally {
    await fixture.cleanup()
  }
})

test('recognizes Expo auth route groups as high risk', () => {
  const base = baseFeatureInput()
  const feature = featureDefinitionSchema.parse(
    baseFeatureInput({
      tasks: [
        {
          ...base.tasks![0],
          files: [{ path: 'app/(auth)/sign-in.tsx', operation: 'modify' }],
        },
      ],
    }),
  )
  const { risk } = deriveTaskRisk({ task: feature.tasks[0] })
  assert.equal(risk.level, 'high')
  assert.equal(risk.requiresModelInversion, true)
  assert.equal(risk.minimumEvaluations, 2)
})

function initGit(props: { root: string }): void {
  execFileSync('git', ['init'], { cwd: props.root, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: props.root })
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: props.root })
  execFileSync('git', ['add', '.'], { cwd: props.root })
  execFileSync('git', ['commit', '-m', 'baseline'], { cwd: props.root, stdio: 'ignore' })
}

test('completion handles files outside the task writable scope according to ownership and autonomy', async () => {
  // 1. Default autonomy (`scope: 'agent'`) records an unowned file in scopeExtensions.
  const autoFixture = await createTempRepository()
  try {
    initGit({ root: autoFixture.root })
    const claim = await claimTask({
      feature: autoFixture.feature,
      stateFile: autoFixture.stateFile,
      planVersion: autoFixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      root: autoFixture.root,
    })
    await mkdir(join(autoFixture.root, 'src'), { recursive: true })
    await writeFile(
      join(autoFixture.root, 'src', 'other.ts'),
      'export const other = true\n',
      'utf8',
    )

    const completed = await completeTask({
      feature: autoFixture.feature,
      stateFile: autoFixture.stateFile,
      planVersion: autoFixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: claim.session,
      root: autoFixture.root,
    })
    assert.equal(completed.taskState.status, 'implemented')
    assert.deepEqual(
      completed.taskState.scopeExtensions?.map((item) => item.path),
      ['src/other.ts'],
    )
  } finally {
    await autoFixture.cleanup()
  }

  // 2. When `features.autonomy.scope` is `'human'`, completion rejects and records a scopeRequest.
  const humanFixture = await createTempRepository()
  try {
    await writeProjectConfig({
      root: humanFixture.root,
      source: `export default { features: { autonomy: { scope: 'human' } } }\n`,
    })
    initGit({ root: humanFixture.root })
    const claim = await claimTask({
      feature: humanFixture.feature,
      stateFile: humanFixture.stateFile,
      planVersion: humanFixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      root: humanFixture.root,
    })
    await mkdir(join(humanFixture.root, 'src'), { recursive: true })
    await writeFile(
      join(humanFixture.root, 'src', 'other.ts'),
      'export const other = true\n',
      'utf8',
    )

    await assert.rejects(
      () =>
        completeTask({
          feature: humanFixture.feature,
          stateFile: humanFixture.stateFile,
          planVersion: humanFixture.planVersion,
          taskId: 'T-01',
          agent: 'codex',
          session: claim.session,
          root: humanFixture.root,
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_TASK_SCOPE_VIOLATION',
    )
  } finally {
    await humanFixture.cleanup()
  }

  // 3. Files owned by another task are always rejected, even when `scope: 'agent'`.
  const base = baseFeatureInput()
  const ownedFixture = await createTempRepository({
    feature: baseFeatureInput({
      tasks: [
        base.tasks![0],
        {
          ...base.tasks![0],
          id: 'T-02',
          title: 'Other task',
          files: [{ path: 'src/other.ts', operation: 'create' }],
        },
      ],
      evaluations: [{ ...base.evaluations![0], taskIds: ['T-01', 'T-02'] }],
    }),
  })
  try {
    initGit({ root: ownedFixture.root })
    const claim = await claimTask({
      feature: ownedFixture.feature,
      stateFile: ownedFixture.stateFile,
      planVersion: ownedFixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      root: ownedFixture.root,
    })
    await mkdir(join(ownedFixture.root, 'src'), { recursive: true })
    await writeFile(
      join(ownedFixture.root, 'src', 'other.ts'),
      'export const other = true\n',
      'utf8',
    )

    await assert.rejects(
      () =>
        completeTask({
          feature: ownedFixture.feature,
          stateFile: ownedFixture.stateFile,
          planVersion: ownedFixture.planVersion,
          taskId: 'T-01',
          agent: 'codex',
          session: claim.session,
          root: ownedFixture.root,
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_TASK_SCOPE_VIOLATION',
    )
  } finally {
    await ownedFixture.cleanup()
  }
})

test('completion accepts only the declared writable file and verification rechecks scope', async () => {
  const fixture = await createTempRepository()
  try {
    initGit({ root: fixture.root })
    const claim = await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      root: fixture.root,
    })
    await mkdir(join(fixture.root, 'src'), { recursive: true })
    await writeFile(
      join(fixture.root, 'src', 'workflow.ts'),
      'export const workflow = true\n',
      'utf8',
    )

    const completed = await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: claim.session,
      root: fixture.root,
    })
    assert.equal(completed.taskState.status, 'implemented')
    assert.deepEqual(completed.scope?.outOfScopeFiles, [])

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
    await writeFile(
      join(fixture.root, 'src', 'other.ts'),
      'export const other = true\n',
      'utf8',
    )

    await assert.rejects(
      () =>
        verifyTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          reviewer: 'reviewer',
          root: fixture.root,
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_TASK_SCOPE_VIOLATION',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('high-risk verification requires a second evaluation', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    tasks: [
      {
        ...base.tasks![0],
        files: [{ path: 'src/auth/session.ts', operation: 'create' }],
      },
    ],
  })
  const fixture = await createTempRepository({ feature })
  try {
    const claim = await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      model: 'claude-test',
    })
    await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: claim.session,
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

    await assert.rejects(
      () =>
        verifyTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          reviewer: 'reviewer',
          reviewerModel: 'gpt-test',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_VERIFICATION_PROFILE',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('high-risk verification requires model inversion and a second evaluation', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    tasks: [
      {
        ...base.tasks![0],
        files: [{ path: 'src/auth/session.ts', operation: 'create' }],
      },
    ],
    evaluations: [
      base.evaluations![0],
      {
        ...base.evaluations![0],
        id: 'E-02',
        title: 'Session authorization',
        description: 'Verify the auth session behavior.',
      },
    ],
  })
  const fixture = await createTempRepository({ feature })
  try {
    const claim = await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      model: 'claude-test',
      provider: 'anthropic',
    })
    await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: claim.session,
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
    await recordEvaluation({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      evaluationId: 'E-02',
      result: 'pass',
      evaluatedBy: 'reviewer',
    })

    await assert.rejects(
      () =>
        verifyTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          reviewer: 'reviewer',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_VERIFICATION_PROFILE',
    )
    await assert.rejects(
      () =>
        verifyTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          reviewer: 'reviewer',
          reviewerModel: 'claude-test',
          reviewerProvider: 'anthropic',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_VERIFICATION_PROFILE',
    )

    const verified = await verifyTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      reviewer: 'reviewer',
      reviewerModel: 'gpt-test',
      reviewerProvider: 'openai',
    })
    assert.equal(verified.taskState.status, 'verified')
    assert.equal(verified.taskState.reviewModel, 'gpt-test')
  } finally {
    await fixture.cleanup()
  }
})

test('self-verification is refused by default and allowed with an explicit flag', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    tasks: [
      {
        ...base.tasks![0],
        files: [{ path: 'src/auth/session.ts', operation: 'create' }],
      },
    ],
    evaluations: [
      base.evaluations![0],
      {
        ...base.evaluations![0],
        id: 'E-02',
        title: 'Session authorization',
        description: 'Verify the auth session behavior.',
      },
    ],
  })
  const fixture = await createTempRepository({ feature })
  try {
    const claim = await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      model: 'claude-test',
      provider: 'anthropic',
    })
    await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: claim.session,
    })
    await startReview({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      taskId: 'T-01',
      reviewer: 'codex',
    })
    for (const evaluationId of ['E-01', 'E-02']) {
      await recordEvaluation({
        feature: fixture.feature,
        stateFile: fixture.stateFile,
        planVersion: fixture.planVersion,
        evaluationId,
        result: 'pass',
        evaluatedBy: 'codex',
      })
    }

    await assert.rejects(
      () =>
        verifyTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          reviewer: 'codex',
          reviewerModel: 'gpt-test',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_CONFLICT',
    )

    const verified = await verifyTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      reviewer: 'codex',
      allowSelfReview: true,
      note: 'Self-verification accepted by the human.',
    })
    assert.equal(verified.taskState.status, 'verified')
    assert.equal(verified.taskState.verifiedBy, 'codex')

    const shortEvidence = await createTempRepository({ feature })
    try {
      const shortClaim = await claimTask({
        feature: shortEvidence.feature,
        stateFile: shortEvidence.stateFile,
        planVersion: shortEvidence.planVersion,
        taskId: 'T-01',
        agent: 'codex',
        model: 'claude-test',
      })
      await completeTask({
        feature: shortEvidence.feature,
        stateFile: shortEvidence.stateFile,
        planVersion: shortEvidence.planVersion,
        taskId: 'T-01',
        agent: 'codex',
        session: shortClaim.session,
      })
      await startReview({
        feature: shortEvidence.feature,
        stateFile: shortEvidence.stateFile,
        taskId: 'T-01',
        reviewer: 'codex',
      })
      await recordEvaluation({
        feature: shortEvidence.feature,
        stateFile: shortEvidence.stateFile,
        planVersion: shortEvidence.planVersion,
        evaluationId: 'E-01',
        result: 'pass',
        evaluatedBy: 'codex',
      })
      await assert.rejects(
        () =>
          verifyTask({
            feature: shortEvidence.feature,
            stateFile: shortEvidence.stateFile,
            planVersion: shortEvidence.planVersion,
            taskId: 'T-01',
            reviewer: 'codex',
            allowSelfReview: true,
          }),
        (error: unknown) =>
          error instanceof AgentCenterError && error.code === 'E_MISSING_EVIDENCE',
      )
    } finally {
      await shortEvidence.cleanup()
    }
  } finally {
    await fixture.cleanup()
  }
})

test('the feature’s own review evidence does not count against task scope', async () => {
  const fixture = await createTempRepository()
  try {
    initGit({ root: fixture.root })
    const claim = await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      root: fixture.root,
    })
    await mkdir(join(fixture.root, 'src'), { recursive: true })
    await writeFile(
      join(fixture.root, 'src', 'workflow.ts'),
      'export const workflow = true\n',
    )
    const evidence = join(fixture.root, 'review', fixture.feature.id, 'T-01')
    await mkdir(evidence, { recursive: true })
    await writeFile(join(evidence, 'test.log'), 'ok\n')
    execFileSync('git', ['add', '.'], { cwd: fixture.root })
    execFileSync('git', ['commit', '-m', 'work and evidence'], {
      cwd: fixture.root,
      stdio: 'ignore',
    })

    const completed = await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: claim.session,
      root: fixture.root,
    })
    assert.deepEqual(completed.scope?.changedFiles, ['src/workflow.ts'])

    // Another feature's review folder is still outside this task's scope.
    const other = join(fixture.root, 'review', 'another-feature')
    await mkdir(other, { recursive: true })
    await writeFile(join(other, 'notes.md'), 'not this feature\n')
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
    await assert.rejects(
      () =>
        verifyTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          reviewer: 'reviewer',
          root: fixture.root,
        }),
      (error: unknown) =>
        error instanceof AgentCenterError &&
        error.code === 'E_TASK_SCOPE_VIOLATION' &&
        error.message.includes('review/another-feature/notes.md'),
    )
  } finally {
    await fixture.cleanup()
  }
})
