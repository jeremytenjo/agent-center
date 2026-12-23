import assert from 'node:assert/strict'
import test from 'node:test'

import {
  recordEvaluation,
  recordProductionRun,
} from '../src/core/evaluation/recordEvaluation/recordEvaluation'
import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { completeTask } from '../src/core/tasks/taskLifecycle/taskLifecycle'
import { verifyTask } from '../src/core/tasks/verifyTask/verifyTask'
import {
  reopenTask,
  reworkTask,
  startReview,
} from '../src/core/tasks/taskLifecycle/taskReview/taskReview'
import {
  claimTask,
  recoverStaleClaims,
  releaseTask,
} from '../src/core/tasks/taskLifecycle/taskClaims/taskClaims'
import { deriveTaskReadiness } from '../src/core/tasks/deriveTaskReadiness/deriveTaskReadiness'
import { AgentCenterError } from '../src/core/errors/AgentCenterError'

import { baseFeatureInput, createTempRepository } from './helpers/fixtures'

test('claim, implement, review, evaluate, and verify happen in separate states', async () => {
  const fixture = await createTempRepository()
  try {
    const claimed = await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
    })
    assert.equal(claimed.taskState.status, 'in_progress')
    assert.equal(claimed.taskState.claimedBy, 'codex')

    const completed = await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
      note: 'Implemented the workflow.',
    })
    assert.equal(completed.taskState.status, 'implemented')

    const review = await startReview({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      taskId: 'T-01',
      reviewer: 'review-agent',
    })
    assert.equal(review.taskState.status, 'in_review')

    await assert.rejects(
      () =>
        verifyTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          reviewer: 'review-agent',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_MISSING_EVIDENCE',
    )

    const evaluation = await recordEvaluation({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      evaluationId: 'E-01',
      result: 'pass',
      evaluatedBy: 'review-agent',
      gitRevision: 'abc123',
      harness: {
        agent: 'codex',
        provider: 'openai',
        model: 'gpt-test',
        sessionId: 'session-1',
        toolCallCount: 12,
        retryCount: 1,
        duplicateToolCallCount: 0,
        latencyMs: 42_000,
        contextTokens: 12_000,
        stopReason: 'finish',
      },
    })
    assert.equal(evaluation.run.result, 'pass')
    assert.equal(evaluation.run.rubricVersions[0].version, 1)
    assert.equal(evaluation.run.harness?.model, 'gpt-test')
    assert.equal(evaluation.run.harness?.toolCallCount, 12)

    await assert.rejects(
      () =>
        verifyTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          reviewer: 'codex',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_CONFLICT',
    )

    const verified = await verifyTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      reviewer: 'review-agent',
      note: 'Replay passed.',
    })
    assert.equal(verified.taskState.status, 'verified')
    assert.equal(verified.taskState.verifiedBy, 'review-agent')

    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const readiness = deriveTaskReadiness({
      feature: fixture.feature,
      state,
      planVersion: fixture.planVersion,
      planApproved: true,
    })
    assert.equal(readiness.tasks[0].ready, false)
    assert.equal(readiness.tasks[0].effectiveStatus, 'verified')
  } finally {
    await fixture.cleanup()
  }
})

test('concurrent claims produce exactly one owner', async () => {
  const fixture = await createTempRepository()
  try {
    const results = await Promise.allSettled([
      claimTask({
        feature: fixture.feature,
        stateFile: fixture.stateFile,
        planVersion: fixture.planVersion,
        taskId: 'T-01',
        agent: 'agent-a',
        session: 'a',
      }),
      claimTask({
        feature: fixture.feature,
        stateFile: fixture.stateFile,
        planVersion: fixture.planVersion,
        taskId: 'T-01',
        agent: 'agent-b',
        session: 'b',
      }),
    ])
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    )
    assert.equal(rejected.length, 1)
    assert.equal(rejected[0].reason.code, 'E_TASK_CLAIMED')

    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(state.tasks['T-01'].status, 'in_progress')
    assert.ok(['agent-a', 'agent-b'].includes(state.tasks['T-01'].claimedBy ?? ''))
  } finally {
    await fixture.cleanup()
  }
})

test('a stale expected revision is rejected without claiming', async () => {
  const fixture = await createTempRepository()
  try {
    await assert.rejects(
      () =>
        claimTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          agent: 'codex',
          expectedRevision: 999,
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_STALE_VERSION',
    )
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(state.tasks['T-01'], undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('tasks with unverified dependencies are not ready to claim', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    tasks: [
      {
        ...base.tasks![0],
        id: 'T-01',
        files: [{ path: 'src/one.ts', operation: 'create' }],
      },
      {
        ...base.tasks![0],
        id: 'T-02',
        title: 'Dependent task',
        dependsOn: ['T-01'],
        files: [{ path: 'src/two.ts', operation: 'create' }],
      },
    ],
    evaluations: [{ ...base.evaluations![0], taskIds: ['T-01', 'T-02'] }],
  })
  const fixture = await createTempRepository({ feature })
  try {
    await assert.rejects(
      () =>
        claimTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-02',
          agent: 'codex',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_TASK_NOT_READY',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('changes-required tasks can be re-claimed and stale claims can be recovered', async () => {
  const fixture = await createTempRepository()
  try {
    const claimed = await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
      now: '2026-01-15T10:00:00.000Z',
    })
    assert.equal(claimed.session, 'session-1')
    await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
    })
    await startReview({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      taskId: 'T-01',
      reviewer: 'reviewer',
    })
    const rework = await reworkTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      taskId: 'T-01',
      reviewer: 'reviewer',
      reason: 'The empty state is missing.',
    })
    assert.equal(rework.taskState.status, 'changes_required')

    const reclaimed = await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'agent-b',
      session: 'session-2',
      now: '2026-01-15T13:00:00.000Z',
    })
    assert.equal(reclaimed.taskState.status, 'in_progress')

    const recovered = await recoverStaleClaims({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      olderThanMinutes: 60,
      agent: 'recovery-agent',
      now: '2026-01-16T12:00:00.000Z',
    })
    assert.deepEqual(recovered.recoveredTaskIds, ['T-01'])
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(state.tasks['T-01'].status, 'todo')
    assert.equal(state.tasks['T-01'].claimedBy, undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('release returns a claim to todo and rejects a different session', async () => {
  const fixture = await createTempRepository()
  try {
    await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
    })
    await assert.rejects(
      () =>
        releaseTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          taskId: 'T-01',
          agent: 'codex',
          session: 'wrong',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_CONFLICT',
    )
    const released = await releaseTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
    })
    assert.equal(released.taskState.status, 'todo')
  } finally {
    await fixture.cleanup()
  }
})

test('records production runs with observed metrics and preserves history', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    ...base,
    productionEvaluations: [
      {
        id: 'PE-01',
        title: 'Completion after launch',
        description: 'Measure the completion rate.',
        outcomeId: 'SM-01',
        metricName: 'Workflow completion',
        metricDescription: 'Share of users completing the workflow.',
        measurementMethod: 'Existing analytics provider.',
        dataSource: 'Existing analytics integration',
        baseline: 'Capture before launch.',
        target: '+10% relative',
        measurementWindow: 'Four weeks',
        reviewer: 'Analytics owner',
        requirements: ['REQ-01'],
        rubricCriteria: ['RC-01'],
        status: 'pending',
      },
    ],
  })
  const fixture = await createTempRepository({ feature })
  try {
    const first = await recordProductionRun({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      productionEvaluationId: 'PE-01',
      recordedBy: 'analytics-owner',
      measurementStart: '2026-02-01T00:00:00.000Z',
      measurementEnd: '2026-02-28T00:00:00.000Z',
      metrics: [{ name: 'Workflow completion', value: 0.42, target: 0.4, met: true }],
      outcomeAssessment: 'achieved',
      evidence: [
        {
          id: 'EV-01',
          type: 'url',
          description: 'Analytics dashboard',
          url: 'https://example.com/dashboard',
        },
      ],
    })
    assert.equal(first.run.outcomeAssessment, 'achieved')
    const second = await recordProductionRun({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      productionEvaluationId: 'PE-01',
      recordedBy: 'analytics-owner',
      measurementStart: '2026-03-01T00:00:00.000Z',
      measurementEnd: '2026-03-28T00:00:00.000Z',
      metrics: [{ name: 'Workflow completion', value: 0.31, target: 0.4, met: false }],
      outcomeAssessment: 'not_achieved',
    })
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(state.productionRuns.length, 2)
    assert.equal(second.run.outcomeAssessment, 'not_achieved')
  } finally {
    await fixture.cleanup()
  }
})

test('passing evaluations require declared evidence and cannot hide critical findings', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    evaluations: [
      {
        ...base.evaluations![0],
        evidenceRequired: ['Replay recording'],
      },
    ],
  })
  const fixture = await createTempRepository({ feature })
  try {
    await assert.rejects(
      () =>
        recordEvaluation({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          evaluationId: 'E-01',
          result: 'pass',
          evaluatedBy: 'reviewer',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_MISSING_EVIDENCE',
    )
    await assert.rejects(
      () =>
        recordEvaluation({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          evaluationId: 'E-01',
          result: 'pass',
          evaluatedBy: 'reviewer',
          evidence: [
            {
              id: 'EV-01',
              type: 'manual',
              description: 'A manual observation',
            },
          ],
          findings: [
            {
              id: 'F-01',
              severity: 'critical',
              description: 'A critical requirement failed.',
              evidenceIds: [],
            },
          ],
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_VALIDATION_FAILED',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('claims fail when a planned modify or reuse file is missing from the repository', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    tasks: [
      {
        ...base.tasks![0],
        files: [{ path: 'components/MissingFile.tsx', operation: 'reuse', imports: [] }],
      },
    ],
  })
  const fixture = await createTempRepository({ feature })
  try {
    await assert.rejects(
      () =>
        claimTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
          agent: 'codex',
          root: fixture.root,
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_TASK_NOT_READY',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('reopen invalidates completed or verified work when the plan changes', async () => {
  const fixture = await createTempRepository()
  try {
    const claim = await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: 's1',
    })
    await completeTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: claim.session,
    })

    const reopened = await reopenTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      taskId: 'T-01',
      actor: 'human',
      reason: 'Plan changed after implementation.',
    })
    assert.equal(reopened.taskState.status, 'changes_required')
    assert.equal(
      reopened.taskState.changesRequiredReason,
      'Plan changed after implementation.',
    )

    await assert.rejects(
      () =>
        reopenTask({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          taskId: 'T-01',
          actor: 'human',
          reason: 'again',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError && error.code === 'E_INVALID_TRANSITION',
    )
  } finally {
    await fixture.cleanup()
  }
})
