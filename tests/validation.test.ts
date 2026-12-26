import assert from 'node:assert/strict'
import test from 'node:test'

import { deriveFeatureStage } from '../src/core/features/deriveFeatureStage/deriveFeatureStage'
import { deriveTaskReadiness } from '../src/core/tasks/deriveTaskReadiness/deriveTaskReadiness'
import { featureDefinitionSchema } from '../src/schemas/feature.schema'
import { revokeCurrentRubricApprovals } from '../src/core/approvals/approvePlan/approvePlan'
import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { computePlanVersion } from '../src/core/version/computePlanVersion/computePlanVersion'
import { validateFeature } from '../src/core/validation/validateFeature/validateFeature'
import {
  claimTask,
  releaseTask,
} from '../src/core/tasks/taskLifecycle/taskClaims/taskClaims'
import type { FeatureDefinition } from '../src/schemas/feature.schema'

import { baseFeatureInput, createTempRepository } from './helpers/fixtures'

async function validateFixture(props: {
  fixture: Awaited<ReturnType<typeof createTempRepository>>
  feature?: FeatureDefinition
  planVersion?: string
}) {
  const feature = props.feature ?? props.fixture.feature
  const version = props.planVersion ?? computePlanVersion({ feature }).planVersion
  const { state } = await readFeatureState({
    featureId: props.fixture.featureId,
    stateFile: props.fixture.stateFile,
  })
  return validateFeature({
    feature,
    state,
    planVersion: version,
  })
}

test('a fully specified approved feature has no findings', async () => {
  const fixture = await createTempRepository()
  try {
    const validation = await validateFixture({ fixture })
    assert.deepEqual(validation.errors, [])
    assert.deepEqual(validation.warnings, [])
    assert.equal(validation.planApproval.approved, true)
  } finally {
    await fixture.cleanup()
  }
})

test('product discovery validation reports missing problem, users, and outcome', async () => {
  const feature = baseFeatureInput({
    discovery: {
      ...baseFeatureInput().discovery,
      problem: '',
      targetUsers: [],
      desiredOutcome: '',
      successMetrics: [],
    },
  })
  const fixture = await createTempRepository({ feature, approved: false })
  try {
    const validation = await validateFixture({ fixture })
    const codes = validation.errors.map((finding) => finding.code)
    assert.ok(codes.includes('AC215'))
    assert.ok(codes.includes('AC216'))
    assert.ok(codes.includes('AC217'))
    assert.ok(validation.warnings.some((finding) => finding.code === 'AC219'))
  } finally {
    await fixture.cleanup()
  }
})

test('requirements without user needs and unresolved blocking questions are visible', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    requirements: [{ ...base.requirements![0], userNeedIds: [] }],
    discovery: {
      ...base.discovery!,
      openQuestions: [
        {
          id: 'Q-01',
          question: 'Which scope is approved?',
          blocking: true,
          status: 'open',
        },
      ],
    },
  })
  const fixture = await createTempRepository({ feature, approved: false })
  try {
    const validation = await validateFixture({ fixture })
    assert.ok(validation.warnings.some((finding) => finding.code === 'AC218'))
    assert.ok(validation.errors.some((finding) => finding.code === 'AC220'))
  } finally {
    await fixture.cleanup()
  }
})

test('detects circular task dependencies', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    tasks: [
      { ...base.tasks![0], dependsOn: ['T-02'] },
      {
        ...base.tasks![0],
        id: 'T-02',
        title: 'Second task',
        files: [{ path: 'src/second.ts', operation: 'create' }],
        dependsOn: ['T-01'],
      },
    ],
    evaluations: [{ ...base.evaluations![0], taskIds: ['T-01', 'T-02'] }],
  })
  const fixture = await createTempRepository({ feature, approved: false })
  try {
    const validation = await validateFixture({ fixture })
    assert.ok(validation.errors.some((finding) => finding.code === 'AC202'))
  } finally {
    await fixture.cleanup()
  }
})

test('detects missing references, duplicate ids, and missing requirement coverage', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    tasks: [
      {
        ...base.tasks![0],
        acceptanceCriteria: ['AC-01', 'AC-99'],
        files: [{ path: 'src/one.ts', operation: 'create' }],
      },
      {
        ...base.tasks![0],
        id: 'T-01',
        title: 'Duplicate task id',
        files: [{ path: 'src/two.ts', operation: 'create' }],
      },
    ],
    acceptanceCriteria: [{ ...base.acceptanceCriteria![0], requirementIds: [] }],
  })
  const fixture = await createTempRepository({ feature, approved: false })
  try {
    const validation = await validateFixture({ fixture })
    const codes = validation.errors.map((finding) => finding.code)
    assert.ok(codes.includes('AC201'))
    assert.ok(codes.includes('AC200'))
    assert.ok(codes.includes('AC205'))
  } finally {
    await fixture.cleanup()
  }
})

test('detects missing critical evaluation coverage', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    evaluations: [
      {
        ...base.evaluations![0],
        rubricCriteria: [],
      },
    ],
  })
  const fixture = await createTempRepository({ feature, approved: false })
  try {
    const validation = await validateFixture({ fixture })
    assert.ok(validation.errors.some((finding) => finding.code === 'AC207'))
  } finally {
    await fixture.cleanup()
  }
})

test('detects conflicting file ownership between tasks', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    tasks: [
      { ...base.tasks![0], files: [{ path: 'src/shared.ts', operation: 'create' }] },
      {
        ...base.tasks![0],
        id: 'T-02',
        title: 'Second writer',
        files: [{ path: 'src/shared.ts', operation: 'modify' }],
      },
    ],
    evaluations: [{ ...base.evaluations![0], taskIds: ['T-01', 'T-02'] }],
  })
  const fixture = await createTempRepository({ feature, approved: false })
  try {
    const validation = await validateFixture({ fixture })
    assert.ok(validation.errors.some((finding) => finding.code === 'AC209'))
  } finally {
    await fixture.cleanup()
  }
})

test('detects a stale plan approval after definitions change', async () => {
  const fixture = await createTempRepository()
  try {
    const changed: FeatureDefinition = {
      ...fixture.feature,
      requirements: [
        {
          ...fixture.feature.requirements[0],
          description: 'Changed requirement after approval.',
        },
      ],
    }
    const validation = await validateFixture({ fixture, feature: changed })
    assert.ok(validation.errors.some((finding) => finding.code === 'AC226'))
  } finally {
    await fixture.cleanup()
  }
})

test('a released task does not block approval of a changed plan, but an active stale claim does', async () => {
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
    const changed: FeatureDefinition = {
      ...fixture.feature,
      tasks: [
        {
          ...fixture.feature.tasks[0],
          title: 'Changed task after claim',
        },
      ],
    }
    const active = await validateFixture({ fixture, feature: changed })
    assert.ok(active.errors.some((finding) => finding.code === 'AC211'))

    await releaseTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
    })
    const released = await validateFixture({ fixture, feature: changed })
    assert.ok(!released.errors.some((finding) => finding.code === 'AC211'))
    assert.ok(released.errors.some((finding) => finding.code === 'AC226'))
    const releasedTask = released.readiness.tasks.find((item) => item.task.id === 'T-01')
    assert.equal(releasedTask?.planConflict, false)
    assert.ok(!releasedTask?.blockers.some((blocker) => blocker.code === 'PLAN_STALE'))
  } finally {
    await fixture.cleanup()
  }
})

test('detects stale rubric approval when criteria change without a new version', async () => {
  const fixture = await createTempRepository()
  try {
    const changed: FeatureDefinition = {
      ...fixture.feature,
      rubrics: [
        {
          ...fixture.feature.rubrics[0],
          criteria: [
            {
              ...fixture.feature.rubrics[0].criteria[0],
              expectation: 'A changed expectation that was not approved.',
            },
          ],
        },
      ],
    }
    const validation = await validateFixture({ fixture, feature: changed })
    assert.ok(validation.errors.some((finding) => finding.code === 'AC225'))
  } finally {
    await fixture.cleanup()
  }
})

test('critical unvalidated assumptions are visible until the approval acknowledges them', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    discovery: {
      ...base.discovery!,
      assumptions: [
        {
          id: 'AS-01',
          description: 'Users will resume when progress is visible.',
          status: 'unvalidated',
          impact: 'critical',
        },
      ],
    },
  })
  const fixture = await createTempRepository({ feature })
  try {
    const validation = await validateFixture({ fixture })
    assert.equal(validation.criticalUnvalidatedAssumptionIds.includes('AS-01'), true)
    assert.ok(validation.findings.every((finding) => finding.code !== 'AC213'))
  } finally {
    await fixture.cleanup()
  }
})

test('a draft cannot contain unresolved open questions', async () => {
  const base = baseFeatureInput()
  const feature = baseFeatureInput({
    status: 'draft',
    discovery: {
      ...base.discovery!,
      openQuestions: [
        {
          id: 'Q-01',
          question: 'Which source feeds notifications?',
          status: 'open',
          blocking: false,
        },
      ],
    },
  })
  const fixture = await createTempRepository({ feature, approved: false })
  try {
    const validation = await validateFixture({ fixture })
    assert.ok(
      validation.findings.some(
        (finding) => finding.code === 'AC242' && finding.entityId === 'Q-01',
      ),
    )
  } finally {
    await fixture.cleanup()
  }
})

test('revoking current rubric approvals preserves approvals for older versions', async () => {
  const fixture = await createTempRepository()
  try {
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const current = state.rubrics.approvals[0]!
    const older = { ...current, rubricVersion: current.rubricVersion + 1 }
    const result = revokeCurrentRubricApprovals({
      feature: fixture.feature,
      state: { ...state, rubrics: { ...state.rubrics, approvals: [current, older] } },
    })
    assert.equal(result.revoked, 1)
    assert.deepEqual(result.state.rubrics.approvals, [older])
  } finally {
    await fixture.cleanup()
  }
})

test('feature completion follows verified tasks and all approval gates for legacy definitions', async () => {
  const fixture = await createTempRepository()
  try {
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    const ready = deriveTaskReadiness({
      feature: fixture.feature,
      state,
      planVersion: fixture.planVersion,
      planApproved: true,
    }).tasks
    const gates = {
      planApproved: true,
      rubricsApproved: true,
      decisionsApproved: true,
      flowApproved: true,
      architectureApproved: true,
      tasksApproved: true,
      evalsApproved: true,
      summaryApproved: true,
    }
    const verified = ready.map((task) => ({
      ...task,
      effectiveStatus: 'verified' as const,
    }))
    for (const status of ['draft', 'verified', 'completed'] as const) {
      const feature = featureDefinitionSchema.parse({ ...fixture.feature, status })
      assert.equal(
        deriveFeatureStage({
          feature,
          ...gates,
          tasks: verified,
          verificationCurrent: true,
        }),
        'verified',
      )
      assert.equal(
        deriveFeatureStage({
          feature,
          ...gates,
          tasks: verified,
          mergeStatus: 'merged',
          verificationCurrent: true,
        }),
        'completed',
      )
      assert.equal(
        deriveFeatureStage({
          feature,
          ...gates,
          tasks: verified,
          mergeStatus: 'merged',
          verificationCurrent: false,
        }),
        'review',
      )
      assert.notEqual(
        deriveFeatureStage({ feature, ...gates, tasks: ready }),
        'completed',
      )
      assert.equal(
        deriveFeatureStage({ feature, ...gates, planApproved: false, tasks: verified }),
        'draft',
      )
      assert.notEqual(deriveFeatureStage({ feature, ...gates, tasks: [] }), 'completed')
    }
  } finally {
    await fixture.cleanup()
  }
})
