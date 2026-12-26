import assert from 'node:assert/strict'
import test from 'node:test'

import { approveSection } from '../src/core/approvals/approveSection/approveSection'
import {
  grantDelegation,
  resolveAutonomy,
  withApprovalAuthority,
} from '../src/core/approvals/approvalAuthority/approvalAuthority'
import { listPendingActions } from '../src/core/approvals/pendingActions/listPendingActions'
import { resolvePendingAction } from '../src/core/approvals/pendingActions/resolvePendingAction'
import { resolvePlanApproval } from '../src/core/approvals/resolvePlanApproval/resolvePlanApproval'
import {
  acceptDecisionDraft,
  proposeDecisionDraft,
} from '../src/core/decisions/decisionDrafts/decisionDrafts'
import { AgentCenterError } from '../src/core/errors/AgentCenterError'
import { recordEvaluation } from '../src/core/evaluation/recordEvaluation/recordEvaluation'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { deriveTaskRisk } from '../src/core/tasks/deriveTaskRisk/deriveTaskRisk'
import { claimTask } from '../src/core/tasks/taskLifecycle/taskClaims/taskClaims'
import { blockTask } from '../src/core/tasks/taskLifecycle/taskBlocking/taskBlocking'
import { validatePlan } from '../src/core/validation/validatePlan/validatePlan'
import { computePlanVersion } from '../src/core/version/computePlanVersion/computePlanVersion'
import {
  featureDefinitionSchema,
  type FeatureDefinition,
} from '../src/schemas/feature.schema'

import {
  baseFeatureInput,
  createTempRepository,
  FIXED_TIME,
  writeProjectConfig,
} from './helpers/fixtures'

test('section-scoped approvals survive unrelated edits and only invalidate changed sections', async () => {
  const fixture = await createTempRepository()
  try {
    const bundle = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })

    // Renaming title/description does not invalidate any section.
    const renamed: FeatureDefinition = {
      ...bundle.feature,
      title: 'Renamed Feature',
      description: 'Updated description.',
    }
    const renamedVersion = computePlanVersion({ feature: renamed }).planVersion
    const renamedApproval = resolvePlanApproval({
      feature: renamed,
      planVersion: renamedVersion,
      approvals: bundle.state.plan.approvals,
      sectionApprovals: bundle.state.sectionApprovals,
    })
    assert.equal(renamedApproval.approved, true)
    assert.deepEqual(renamedApproval.pendingSections, [])

    // Editing tasks invalidates only the tasks section.
    const tasksChanged: FeatureDefinition = {
      ...bundle.feature,
      tasks: [{ ...bundle.feature.tasks[0], title: 'Updated task title' }],
    }
    const tasksChangedVersion = computePlanVersion({ feature: tasksChanged }).planVersion
    const tasksApproval = resolvePlanApproval({
      feature: tasksChanged,
      planVersion: tasksChangedVersion,
      approvals: bundle.state.plan.approvals,
      sectionApprovals: bundle.state.sectionApprovals,
    })
    assert.equal(tasksApproval.approved, false)
    assert.deepEqual(tasksApproval.pendingSections, ['tasks'])

    // Re-approving only the tasks section restores full plan approval.
    const reapproved = approveSection({
      feature: tasksChanged,
      state: bundle.state,
      planVersion: tasksChangedVersion,
      section: 'tasks',
      approvedBy: 'reviewer',
      now: FIXED_TIME,
    })
    const finalApproval = resolvePlanApproval({
      feature: tasksChanged,
      planVersion: tasksChangedVersion,
      approvals: reapproved.state.plan.approvals,
      sectionApprovals: reapproved.state.sectionApprovals,
    })
    assert.equal(finalApproval.approved, true)
    assert.deepEqual(finalApproval.pendingSections, [])
  } finally {
    await fixture.cleanup()
  }
})

test('task claims and evaluation evidence survive unrelated plan edits', async () => {
  const base = baseFeatureInput()
  const fixture = await createTempRepository({
    feature: baseFeatureInput({
      tasks: [
        base.tasks![0],
        {
          ...base.tasks![0],
          id: 'T-02',
          title: 'Second independent task',
          files: [{ path: 'src/second.ts', operation: 'create' }],
        },
      ],
      evaluations: [{ ...base.evaluations![0], taskIds: ['T-01', 'T-02'] }],
    }),
  })
  try {
    await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
    })
    await recordEvaluation({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      evaluationId: 'E-01',
      result: 'pass',
      evaluatedBy: 'reviewer',
    })

    const bundle = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })

    // Editing T-02 leaves T-01's claim and E-01's evidence valid.
    const editedOtherTask: FeatureDefinition = {
      ...bundle.feature,
      tasks: [
        bundle.feature.tasks[0],
        { ...bundle.feature.tasks[1], title: 'Edited second task' },
      ],
    }
    const editedVersion = computePlanVersion({ feature: editedOtherTask }).planVersion
    const validation = validatePlan({
      feature: editedOtherTask,
      state: bundle.state,
      planVersion: editedVersion,
    })
    assert.ok(!validation.findings.some((finding) => finding.code === 'AC211'))
    const t01 = validation.readiness.tasks.find((item) => item.task.id === 'T-01')
    assert.equal(t01?.planConflict, false)
  } finally {
    await fixture.cleanup()
  }
})

test('withApprovalAuthority enforces project autonomy and one-time delegations', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    // Default autonomy leaves plan approval to the human.
    await assert.rejects(
      () =>
        withApprovalAuthority({
          root: fixture.root,
          featureId: fixture.featureId,
          approver: { by: 'codex', actor: 'agent' },
          kind: 'plan',
          target: 'plan',
          run: async () => 'ok',
        }),
      (error: unknown) =>
        error instanceof AgentCenterError &&
        error.message.includes('Plan approval is the person'),
    )

    // Handing the item over allows the agent to run once, then consumes the delegation.
    await mutateFeatureState({
      activityRoot: fixture.root,
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => ({
        state: grantDelegation({
          state,
          kind: 'plan',
          target: 'plan',
          grantedBy: 'reviewer',
          now: FIXED_TIME,
        }).state,
        result: undefined,
      }),
    })
    const delegatedResult = await withApprovalAuthority({
      root: fixture.root,
      featureId: fixture.featureId,
      approver: { by: 'codex', actor: 'agent' },
      kind: 'plan',
      target: 'plan',
      run: async () => 'delegated-ok',
    })
    assert.equal(delegatedResult, 'delegated-ok')

    // Second attempt is rejected because the delegation was consumed.
    await assert.rejects(
      () =>
        withApprovalAuthority({
          root: fixture.root,
          featureId: fixture.featureId,
          approver: { by: 'codex', actor: 'agent' },
          kind: 'plan',
          target: 'plan',
          run: async () => 'should-fail',
        }),
      (error: unknown) => error instanceof AgentCenterError,
    )

    // Setting features.autonomy.plan = 'agent' allows agent approval via policy.
    await writeProjectConfig({
      root: fixture.root,
      source: `export default { features: { autonomy: { plan: 'agent' } } }\n`,
    })
    const policyResult = await withApprovalAuthority({
      root: fixture.root,
      featureId: fixture.featureId,
      approver: { by: 'codex', actor: 'agent' },
      kind: 'plan',
      target: 'plan',
      run: async () => 'policy-ok',
    })
    assert.equal(policyResult, 'policy-ok')
  } finally {
    await fixture.cleanup()
  }
})

test('acceptDecisionDraft approves by default and non-blocking questions do not hold it up', async () => {
  const base = baseFeatureInput()
  const fixture = await createTempRepository({
    feature: baseFeatureInput({
      discovery: {
        ...base.discovery!,
        openQuestions: [
          {
            id: 'Q-01',
            question: 'Nice-to-have copy detail?',
            status: 'open',
            blocking: false,
          },
        ],
      },
    }),
  })
  try {
    const { result: draft } = await mutateFeatureState({
      activityRoot: fixture.root,
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => {
        const proposed = proposeDecisionDraft({
          feature: fixture.feature,
          state,
          author: { type: 'agent', id: 'codex' },
          planVersion: fixture.planVersion,
          input: {
            title: 'Use local storage',
            context: 'Need simple persistence.',
            decision: 'Persist in local storage.',
            rationale: 'No backend needed.',
            alternatives: [{ option: 'Cookies', rationale: 'Size limit' }],
            tradeoffs: ['Client-only'],
            sources: [],
            affectedRequirementIds: ['REQ-01'],
            affectedTaskIds: ['T-01'],
          },
          now: FIXED_TIME,
        })
        return { state: proposed.state, result: proposed.draft }
      },
    })

    const accepted = await acceptDecisionDraft({
      root: fixture.root,
      featureId: fixture.featureId,
      draftId: draft.id,
      acceptedBy: 'reviewer',
    })
    assert.equal(accepted.approved, true)
    const bundle = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.ok(bundle.state.decisions.approvals.some((a) => a.decisionId === 'D-01'))
  } finally {
    await fixture.cleanup()
  }
})

test('listPendingActions and resolvePendingAction handle plan approval, delegation, and unblocking', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    const bundle = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const autonomy = await resolveAutonomy({ root: fixture.root })
    const initial = listPendingActions({
      feature: bundle.feature,
      state: bundle.state,
      planVersion: bundle.planVersion,
      autonomy,
    })
    assert.equal(initial.length, 1)
    assert.equal(initial[0].id, 'plan')
    assert.equal(initial[0].canDelegate, true)
    assert.equal(initial[0].delegated, false)

    // Delegate the plan to the agent.
    await resolvePendingAction({
      root: fixture.root,
      featureId: fixture.featureId,
      actionId: 'plan',
      choice: 'delegate',
      by: 'reviewer',
    })
    const afterDelegate = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const delegatedActions = listPendingActions({
      feature: afterDelegate.feature,
      state: afterDelegate.state,
      planVersion: afterDelegate.planVersion,
      autonomy,
    })
    assert.equal(delegatedActions[0].delegated, true)

    // Approve the plan directly through resolvePendingAction.
    await resolvePendingAction({
      root: fixture.root,
      featureId: fixture.featureId,
      actionId: 'plan',
      choice: 'approve',
      by: 'reviewer',
    })
    const afterApprove = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(
      resolvePlanApproval({
        feature: afterApprove.feature,
        planVersion: afterApprove.planVersion,
        approvals: afterApprove.state.plan.approvals,
        sectionApprovals: afterApprove.state.sectionApprovals,
      }).approved,
      true,
    )

    // Block a task and unblock it through resolvePendingAction.
    await claimTask({
      feature: afterApprove.feature,
      stateFile: afterApprove.stateFile,
      planVersion: afterApprove.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
    })
    await blockTask({
      feature: afterApprove.feature,
      stateFile: afterApprove.stateFile,
      taskId: 'T-01',
      agent: 'codex',
      reason: 'Waiting for fixture update',
    })
    const blockedBundle = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const blockedActions = listPendingActions({
      feature: blockedBundle.feature,
      state: blockedBundle.state,
      planVersion: blockedBundle.planVersion,
      autonomy,
    })
    assert.ok(blockedActions.some((item) => item.id === 'unblock:T-01'))

    await resolvePendingAction({
      root: fixture.root,
      featureId: fixture.featureId,
      actionId: 'unblock:T-01',
      choice: 'approve',
      by: 'reviewer',
    })
    const unblockedBundle = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(unblockedBundle.state.tasks['T-01']?.status, 'todo')
  } finally {
    await fixture.cleanup()
  }
})

test('deriveTaskRisk honors custom highRiskPaths from project config', () => {
  const base = baseFeatureInput()
  const feature = featureDefinitionSchema.parse(
    baseFeatureInput({
      tasks: [
        {
          ...base.tasks![0],
          files: [{ path: 'src/ledger/transfer.ts', operation: 'modify' }],
        },
      ],
    }),
  )
  const task = feature.tasks[0]
  const defaultRisk = deriveTaskRisk({ task })
  assert.equal(defaultRisk.risk.level, 'low')

  const customRisk = deriveTaskRisk({
    task,
    highRiskPaths: ['(^|/)ledger/'],
  })
  assert.equal(customRisk.risk.level, 'high')
  assert.equal(customRisk.risk.requiresModelInversion, true)
})
