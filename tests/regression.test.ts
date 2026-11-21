import assert from 'node:assert/strict'
import test from 'node:test'

import { FeatureManagerError } from '../src/core/errors/FeatureManagerError'
import { promoteEvaluationRun } from '../src/core/evaluation/promoteEvaluationRun/promoteEvaluationRun'
import { recordEvaluation } from '../src/core/evaluation/recordEvaluation/recordEvaluation'
import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'

import { createTempRepository } from './helpers/fixtures'

test('promotes a failing evaluation run into a durable regression case', async () => {
  const fixture = await createTempRepository()
  try {
    const run = await recordEvaluation({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      evaluationId: 'E-01',
      result: 'fail',
      evaluatedBy: 'reviewer',
      findings: [
        {
          id: 'F-01',
          severity: 'error',
          description: 'The workflow lost its saved progress.',
          evidenceIds: [],
        },
      ],
      harness: {
        agent: 'codex',
        model: 'gpt-test',
        toolCallCount: 9,
        retryCount: 2,
        duplicateToolCallCount: 1,
      },
    })

    const promoted = await promoteEvaluationRun({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      runId: run.run.runId,
      promotedBy: 'reviewer',
      command: 'npm run test:feature -- sample-feature',
      title: 'Lost progress on reload',
    })

    assert.equal(promoted.regressionCase.caseId, 'RG-01')
    assert.equal(promoted.regressionCase.sourceRunId, run.run.runId)
    assert.equal(promoted.regressionCase.sourceKind, 'pre_release')
    assert.equal(promoted.regressionCase.evaluationId, 'E-01')
    assert.equal(promoted.regressionCase.observedResult, 'fail')
    assert.equal(
      promoted.regressionCase.expectedBehavior,
      'The workflow reaches success.',
    )
    assert.equal(promoted.regressionCase.findings[0].id, 'F-01')
    assert.equal(promoted.state.regressionCases.length, 1)

    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(state.regressionCases[0].title, 'Lost progress on reload')

    await assert.rejects(
      () =>
        promoteEvaluationRun({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          runId: run.run.runId,
          promotedBy: 'reviewer',
          command: 'npm run test:feature -- sample-feature',
        }),
      (error: unknown) =>
        error instanceof FeatureManagerError && error.code === 'E_CONFLICT',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('refuses to promote passing runs', async () => {
  const fixture = await createTempRepository()
  try {
    const run = await recordEvaluation({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      evaluationId: 'E-01',
      result: 'pass',
      evaluatedBy: 'reviewer',
    })
    await assert.rejects(
      () =>
        promoteEvaluationRun({
          feature: fixture.feature,
          stateFile: fixture.stateFile,
          runId: run.run.runId,
          promotedBy: 'reviewer',
          command: 'npm run test:feature -- sample-feature',
        }),
      (error: unknown) =>
        error instanceof FeatureManagerError && error.code === 'E_INVALID_ARGUMENTS',
    )
  } finally {
    await fixture.cleanup()
  }
})
