import assert from 'node:assert/strict'
import test from 'node:test'

import { buildTaskContext } from '../src/core/context/buildTaskContext/buildTaskContext'
import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { FeatureManagerError } from '../src/core/errors/FeatureManagerError'

import { baseFeatureInput, createTempRepository } from './helpers/fixtures'

test('builds a deterministic context package with what and why', async () => {
  const fixture = await createTempRepository()
  try {
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const first = buildTaskContext({
      feature: fixture.feature,
      state,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
    })
    const second = buildTaskContext({
      feature: fixture.feature,
      state,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
    })
    assert.equal(JSON.stringify(first), JSON.stringify(second))
    assert.equal(first.context.feature.problem, fixture.feature.discovery.problem)
    assert.equal(
      first.context.feature.desiredOutcome,
      fixture.feature.discovery.desiredOutcome,
    )
    assert.equal(first.context.task.id, 'T-01')
    assert.deepEqual(
      first.context.acceptanceCriteria.map((criterion) => criterion.id),
      ['AC-01'],
    )
    assert.deepEqual(first.context.files, [
      { path: 'src/workflow.ts', operation: 'create', imports: [] },
    ])
    assert.equal(first.context.rubricCriteria[0].criterion.id, 'RC-01')
    assert.equal(first.context.rubricCriteria[0].rubricApproved, true)
    assert.equal(first.context.generatedFor.planApproved, true)
    assert.equal('tasks' in first.context, false)
    assert.equal('maxAttempts' in first.context.stopPolicy, false)
    assert.deepEqual(first.context.stopPolicy.requiredEvaluationIds, ['E-01'])
    assert.equal(first.context.stopPolicy.review.required, true)
    assert.match(first.context.stopPolicy.finishWhen[0], /AC-01/)
  } finally {
    await fixture.cleanup()
  }
})

test('the context package refuses an unapproved plan', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.throws(
      () =>
        buildTaskContext({
          feature: fixture.feature,
          state,
          planVersion: fixture.planVersion,
          taskId: 'T-01',
        }),
      (error: unknown) =>
        error instanceof FeatureManagerError && error.code === 'E_PLAN_NOT_APPROVED',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('context includes relevant approved decisions and blockers', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    decisions: [
      {
        id: 'D-01',
        title: 'Reuse the existing workflow store',
        context: 'A store already exists.',
        decision: 'Reuse the existing store.',
        alternatives: [],
        rationale: 'Avoid duplicate state.',
        tradeoffs: [],
        status: 'proposed',
        affectedRequirementIds: ['REQ-01'],
        affectedTaskIds: ['T-01'],
      },
    ],
    tasks: [{ ...base.tasks![0], decisionIds: ['D-01'] }],
  })
  const fixture = await createTempRepository({ feature })
  try {
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const { context } = buildTaskContext({
      feature: fixture.feature,
      state,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
    })
    assert.equal(context.decisions[0].decision.id, 'D-01')
    assert.equal(context.decisions[0].effectiveStatus, 'approved')
    assert.equal(context.decisions[0].approvedBy, 'Test human')
  } finally {
    await fixture.cleanup()
  }
})
