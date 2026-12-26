import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import {
  acceptDecisionDraft,
  proposeDecisionDraft,
  rejectDecisionDraft,
  withdrawDecisionDraft,
} from '../src/core/decisions/decisionDrafts/decisionDrafts'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { resolveDecisions } from '../src/core/decisions/resolveDecisions/resolveDecisions'
import { resolvePlanApproval } from '../src/core/approvals/resolvePlanApproval/resolvePlanApproval'
import { runCli } from '../src/cli/runCli/runCli'

import { baseFeatureInput, createTempRepository, FIXED_TIME } from './helpers/fixtures'

const input = {
  title: 'Use a durable queue for delivery',
  context: 'Messages must survive a restart.',
  decision: 'Persist pending messages in state and deliver them in order.',
  alternatives: [
    {
      option: 'In-memory queue',
      rationale: 'Simpler.',
      tradeoffs: 'Loses work on restart.',
    },
  ],
  rationale: 'Delivery has to be recoverable.',
  tradeoffs: ['Adds one state migration.'],
  affectedRequirementIds: ['REQ-01'],
  affectedTaskIds: ['T-01'],
  sources: ['features/sample-feature/feature.ts'],
}

test('a draft does not change the plan version, approvals, or task state', async () => {
  const fixture = await createTempRepository()
  try {
    const before = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const mutated = await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => {
        const result = proposeDecisionDraft({
          feature: before.feature,
          state,
          input,
          author: { type: 'agent', id: 'Planner', agentId: 'agent-1' },
          planVersion: before.planVersion,
          now: FIXED_TIME,
        })
        return { state: result.state, result: result.draft }
      },
    })
    assert.equal(mutated.result.id, 'D-01')
    assert.equal(mutated.result.author.type, 'agent')

    const after = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(after.planVersion, before.planVersion)
    assert.equal(after.state.decisions.drafts.length, 1)
    const approval = resolvePlanApproval({
      feature: after.feature,
      planVersion: after.planVersion,
      approvals: after.state.plan.approvals,
    })
    assert.equal(approval.approved, true)
    assert.equal(approval.stale, false)
  } finally {
    await fixture.cleanup()
  }
})

test('accepting a draft writes the decision and keeps the section approvals', async () => {
  const fixture = await createTempRepository()
  try {
    const before = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const draft = await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => {
        const result = proposeDecisionDraft({
          feature: before.feature,
          state,
          input,
          author: { type: 'agent', id: 'Planner' },
          planVersion: before.planVersion,
          now: FIXED_TIME,
        })
        return { state: result.state, result: result.draft }
      },
    })

    const result = await acceptDecisionDraft({
      root: fixture.root,
      featureId: fixture.featureId,
      draftId: draft.result.id,
      acceptedBy: 'Reviewer',
    })
    assert.notEqual(result.planVersion, before.planVersion)
    assert.equal(result.changedSections.includes('Decisions'), true)

    const after = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(
      after.feature.decisions.some((decision) => decision.id === 'D-01'),
      true,
    )
    assert.equal(after.state.decisions.drafts.length, 0)
    const approval = resolvePlanApproval({
      feature: after.feature,
      planVersion: after.planVersion,
      approvals: after.state.plan.approvals,
    })
    // Decisions carry their own approvals, so the plan's sections stay signed off.
    assert.equal(approval.approved, true)
    assert.deepEqual(approval.pendingSections, [])
  } finally {
    await fixture.cleanup()
  }
})

test('accepting and approving records a human approval for the new content hash', async () => {
  const fixture = await createTempRepository()
  try {
    const before = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const draft = await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => {
        const result = proposeDecisionDraft({
          feature: before.feature,
          state,
          input,
          author: { type: 'agent', id: 'Planner' },
          planVersion: before.planVersion,
          now: FIXED_TIME,
        })
        return { state: result.state, result: result.draft }
      },
    })
    const result = await acceptDecisionDraft({
      root: fixture.root,
      featureId: fixture.featureId,
      draftId: draft.result.id,
      acceptedBy: 'Reviewer',
      approve: true,
    })
    assert.equal(result.approved, true)

    const after = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const resolved = resolveDecisions({ feature: after.feature, state: after.state })
    const decision = resolved.decisions.find((entry) => entry.decision.id === 'D-01')
    assert.equal(decision?.effectiveStatus, 'approved')
    assert.equal(decision?.approval?.approvedBy, 'Reviewer')
    assert.equal(decision?.approval?.actor, 'human')
  } finally {
    await fixture.cleanup()
  }
})

test('superseding an approved decision keeps the old record and links the replacement', async () => {
  const fixture = await createTempRepository({
    feature: baseFeatureInput({
      decisions: [
        {
          id: 'D-01',
          title: 'Use a one-shot process',
          context: 'The first implementation.',
          decision: 'Run a one-shot agent process.',
          rationale: 'Simple.',
          status: 'proposed',
          affectedRequirementIds: ['REQ-01'],
          affectedTaskIds: ['T-01'],
        },
      ],
    }),
  })
  try {
    const before = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const draft = await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => {
        const result = proposeDecisionDraft({
          feature: before.feature,
          state,
          input: { ...input, supersedes: 'D-01' },
          author: { type: 'agent', id: 'Planner' },
          planVersion: before.planVersion,
          now: FIXED_TIME,
        })
        return { state: result.state, result: result.draft }
      },
    })
    assert.equal(draft.result.id, 'D-02')
    assert.equal(draft.result.supersedes, 'D-01')

    await acceptDecisionDraft({
      root: fixture.root,
      featureId: fixture.featureId,
      draftId: 'D-02',
      acceptedBy: 'Reviewer',
    })
    const after = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const old = after.feature.decisions.find((decision) => decision.id === 'D-01')
    assert.equal(old?.status, 'superseded')
    assert.equal(old?.supersededBy, 'D-02')
    const resolved = resolveDecisions({ feature: after.feature, state: after.state })
    assert.equal(
      resolved.decisions.find((entry) => entry.decision.id === 'D-01')?.staleApproval,
      true,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('rejecting keeps the plan unchanged and withdraw respects authorship', async () => {
  const fixture = await createTempRepository()
  try {
    const before = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    const draft = await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => {
        const result = proposeDecisionDraft({
          feature: before.feature,
          state,
          input,
          author: { type: 'agent', id: 'Planner' },
          planVersion: before.planVersion,
          now: FIXED_TIME,
        })
        return { state: result.state, result: result.draft }
      },
    })

    await assert.rejects(
      mutateFeatureState({
        featureId: fixture.featureId,
        stateFile: fixture.stateFile,
        mutate: (state) => ({
          state: withdrawDecisionDraft({
            state,
            draftId: 'D-01',
            authorId: 'Someone else',
          }),
          result: undefined,
        }),
      }),
      /Only its author/,
    )

    const rejected = await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => {
        const result = rejectDecisionDraft({
          state,
          draftId: draft.result.id,
          reviewedBy: 'Reviewer',
          note: 'Not now.',
          now: FIXED_TIME,
        })
        return { state: result.state, result: result.draft }
      },
    })
    assert.equal(rejected.result.status, 'rejected')

    const after = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(after.planVersion, before.planVersion)
    const resolved = resolveDecisions({ feature: after.feature, state: after.state })
    assert.equal(resolved.openDrafts.length, 0)
  } finally {
    await fixture.cleanup()
  }
})

test('a feature-scoped agent cannot load another feature', async () => {
  const fixture = await createTempRepository()
  const previous = process.env.AC_FEATURE_ID
  try {
    process.env.AC_FEATURE_ID = 'some-other-feature'
    await assert.rejects(
      loadFeatureBundle({ root: fixture.root, featureId: fixture.featureId }),
      /scoped to feature/,
    )
  } finally {
    if (previous === undefined) delete process.env.AC_FEATURE_ID
    else process.env.AC_FEATURE_ID = previous
    await fixture.cleanup()
  }
})

test('CLI exposes draft-first decisions and refuses a self-accept with a nonzero exit', async () => {
  const fixture = await createTempRepository()
  try {
    const inputPath = join(fixture.root, 'draft.json')
    await writeFile(inputPath, JSON.stringify(input), 'utf8')

    const propose = await runCli({
      argv: [
        'decision',
        'propose',
        fixture.featureId,
        '--input',
        inputPath,
        '--agent',
        'Planner',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(propose.exitCode, 0, propose.stdout || propose.stderr)
    const body = JSON.parse(propose.stdout) as {
      draft: { id: string }
      planImpact: { planVersion: string; invalidatesApproval: boolean }
    }
    assert.equal(body.draft.id, 'D-01')

    const beforeAccept = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(body.planImpact.invalidatesApproval, true)
    assert.notEqual(body.planImpact.planVersion, beforeAccept.planVersion)

    const refused = await runCli({
      argv: [
        'decision',
        'accept',
        fixture.featureId,
        '--draft',
        'D-01',
        '--by',
        'Planner',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(refused.exitCode, 2)

    const accepted = await runCli({
      argv: [
        'decision',
        'accept',
        fixture.featureId,
        '--draft',
        'D-01',
        '--by',
        'Reviewer',
        '--confirm-human',
        '--approve',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(accepted.exitCode, 0, accepted.stdout || accepted.stderr)

    const after = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(
      after.feature.decisions.some((decision) => decision.id === 'D-01'),
      true,
    )
    assert.equal(after.state.decisions.drafts.length, 0)
  } finally {
    await fixture.cleanup()
  }
})
