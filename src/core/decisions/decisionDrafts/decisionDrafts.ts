import { approveDecision } from '../../approvals/approveDecision/approveDecision'
import type { Decision } from '../../../schemas/decision.schema'
import type {
  Author,
  DecisionDraft,
  DecisionDraftInput,
} from '../../../schemas/decisionDraft.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import {
  applyFeatureEdit,
  restoreFeatureSource,
} from '../../features/applyFeatureEdit/applyFeatureEdit'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { validatePlan } from '../../validation/validatePlan/validatePlan'
import {
  computePlanVersion,
  hashContent,
} from '../../version/computePlanVersion/computePlanVersion'
import {
  changedPlanSections,
  computePlanSections,
} from '../../version/computePlanSections/computePlanSections'

const decisionNumber = (id: string): number => Number(id.slice(2))

export function nextDecisionId(props: {
  feature: FeatureDefinition
  state: FeatureState
}): string {
  const ids = [
    ...props.feature.decisions.map((decision) => decision.id),
    ...props.state.decisions.drafts.map((draft) => draft.id),
  ].map(decisionNumber)
  const next = (ids.length ? Math.max(...ids) : 0) + 1
  return `D-${String(next).padStart(2, '0')}`
}

export function buildDecisionsWithDraft(props: {
  feature: FeatureDefinition
  draft: DecisionDraft
}): Decision[] {
  const target = props.draft.supersedes
  const next = props.feature.decisions.map((decision) =>
    target && decision.id === target
      ? { ...decision, status: 'superseded' as const, supersededBy: props.draft.id }
      : decision,
  )
  const content: Decision = { ...props.draft.content, status: 'proposed' }
  const existingIndex = next.findIndex((decision) => decision.id === content.id)
  if (existingIndex >= 0) next[existingIndex] = content
  else next.push(content)
  return next
}

export function previewPlanImpact(props: {
  feature: FeatureDefinition
  state: FeatureState
  draft: DecisionDraft
}): {
  currentPlanVersion: string
  planVersion: string
  changedSections: string[]
  invalidatesApproval: boolean
} {
  const nextFeature: FeatureDefinition = {
    ...props.feature,
    decisions: buildDecisionsWithDraft({ feature: props.feature, draft: props.draft }),
  }
  const nextVersion = computePlanVersion({ feature: nextFeature })
  return {
    currentPlanVersion: computePlanVersion({ feature: props.feature }).planVersion,
    planVersion: nextVersion.planVersion,
    changedSections: changedPlanSections({
      feature: nextFeature,
      snapshot: computePlanSections({ feature: props.feature }).sections,
    }),
    invalidatesApproval: !props.state.plan.approvals.some(
      (approval) => approval.planVersion === nextVersion.planVersion,
    ),
  }
}

function assertKnownReferences(props: {
  feature: FeatureDefinition
  input: DecisionDraftInput
}): void {
  const requirementIds = new Set(
    props.feature.requirements.map((requirement) => requirement.id),
  )
  const unknownRequirements = props.input.affectedRequirementIds.filter(
    (id) => !requirementIds.has(id),
  )
  if (unknownRequirements.length > 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.validationFailed,
      message: `Unknown requirement ids: ${unknownRequirements.join(', ')}.`,
      details: { unknownRequirementIds: unknownRequirements },
    })
  }
  const taskIds = new Set(props.feature.tasks.map((task) => task.id))
  const unknownTasks = props.input.affectedTaskIds.filter((id) => !taskIds.has(id))
  if (unknownTasks.length > 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.validationFailed,
      message: `Unknown task ids: ${unknownTasks.join(', ')}.`,
      details: { unknownTaskIds: unknownTasks },
    })
  }
  if (!props.input.supersedes) return
  const target = props.feature.decisions.find(
    (decision) => decision.id === props.input.supersedes,
  )
  if (!target) {
    throw new AgentCenterError({
      code: ERROR_CODES.decisionNotFound,
      message: `Decision ${props.input.supersedes} does not exist in feature ${props.feature.id}.`,
    })
  }
  if (target.status === 'superseded') {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidTransition,
      message: `Decision ${target.id} is already superseded by ${target.supersededBy ?? 'another decision'}.`,
    })
  }
}

function draftIdFor(props: {
  feature: FeatureDefinition
  state: FeatureState
  input: DecisionDraftInput
}): string {
  if (props.input.supersedes) {
    const target = props.feature.decisions.find(
      (decision) => decision.id === props.input.supersedes,
    )
    // Reuse the id while the target has no matching human approval: accepting
    // the draft replaces the proposal instead of creating a second decision.
    const approved = target
      ? props.state.decisions.approvals.some(
          (approval) =>
            approval.decisionId === target.id &&
            approval.contentHash === hashContent({ value: target }),
        )
      : false
    if (target && !approved) return target.id
  }
  return nextDecisionId({ feature: props.feature, state: props.state })
}

export function proposeDecisionDraft(props: {
  feature: FeatureDefinition
  state: FeatureState
  input: DecisionDraftInput
  author: Author
  planVersion: string
  now?: string
}): { state: FeatureState; draft: DecisionDraft } {
  assertKnownReferences({ feature: props.feature, input: props.input })
  const id = draftIdFor({
    feature: props.feature,
    state: props.state,
    input: props.input,
  })
  // Reusing an id is a revision of a proposed decision, not a supersession.
  const supersedes =
    props.input.supersedes && props.input.supersedes !== id
      ? props.input.supersedes
      : undefined
  const draft: DecisionDraft = {
    id,
    content: {
      id,
      title: props.input.title,
      context: props.input.context,
      decision: props.input.decision,
      alternatives: props.input.alternatives,
      rationale: props.input.rationale,
      tradeoffs: props.input.tradeoffs,
      status: 'proposed',
      affectedRequirementIds: props.input.affectedRequirementIds,
      affectedTaskIds: props.input.affectedTaskIds,
      proposedBy: props.author.id,
    },
    author: props.author,
    basedOnPlanVersion: props.planVersion,
    ...(supersedes ? { supersedes } : {}),
    status: 'draft',
    sources: props.input.sources,
    createdAt: props.now ?? new Date().toISOString(),
  }
  const drafts = props.state.decisions.drafts.filter(
    (candidate) => !(candidate.status === 'draft' && candidate.id === id),
  )
  return {
    state: {
      ...props.state,
      decisions: {
        ...props.state.decisions,
        drafts: [...drafts, draft],
      },
    },
    draft,
  }
}

export function rejectDecisionDraft(props: {
  state: FeatureState
  draftId: string
  reviewedBy: string
  note?: string
  now?: string
}): { state: FeatureState; draft: DecisionDraft } {
  const draft = props.state.decisions.drafts.find(
    (candidate) => candidate.id === props.draftId,
  )
  if (!draft || draft.status !== 'draft') {
    throw new AgentCenterError({
      code: ERROR_CODES.decisionNotFound,
      message: `No open decision draft ${props.draftId} exists.`,
    })
  }
  const reviewedBy = props.reviewedBy.trim()
  if (!reviewedBy) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A reviewer name is required.',
    })
  }
  const next: DecisionDraft = {
    ...draft,
    status: 'rejected',
    reviewedBy,
    reviewedAt: props.now ?? new Date().toISOString(),
    ...(props.note ? { note: props.note } : {}),
  }
  return {
    state: {
      ...props.state,
      decisions: {
        ...props.state.decisions,
        drafts: props.state.decisions.drafts.map((candidate) =>
          candidate.id === draft.id ? next : candidate,
        ),
      },
    },
    draft: next,
  }
}

export function withdrawDecisionDraft(props: {
  state: FeatureState
  draftId: string
  authorId: string
}): FeatureState {
  const draft = props.state.decisions.drafts.find(
    (candidate) => candidate.id === props.draftId,
  )
  if (!draft || draft.status !== 'draft') {
    throw new AgentCenterError({
      code: ERROR_CODES.decisionNotFound,
      message: `No open decision draft ${props.draftId} exists.`,
    })
  }
  if (draft.author.id !== props.authorId && draft.author.agentId !== props.authorId) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidTransition,
      message: `Draft ${props.draftId} belongs to ${draft.author.id}. Only its author can withdraw it.`,
    })
  }
  return {
    ...props.state,
    decisions: {
      ...props.state.decisions,
      drafts: props.state.decisions.drafts.filter(
        (candidate) => candidate.id !== draft.id,
      ),
    },
  }
}

/**
 * Promotes a draft into the authored plan, validates the result, and restores
 * the previous source when validation fails. The human gate lives in the CLI and
 * API callers; this function only performs the edit and records their decision.
 */
export async function acceptDecisionDraft(props: {
  root: string
  featureId: string
  draftId: string
  acceptedBy: string
  /** Also approve the accepted decision; on unless a caller turns it off. */
  approve?: boolean
  /** Who accepted it: the person, or an agent the project or person allowed. */
  actor?: 'human' | 'agent'
  note?: string
  now?: string
}): Promise<{
  featureId: string
  draftId: string
  planVersion: string
  changedSections: string[]
  path: string
  approved: boolean
}> {
  const { acceptedBy, accepted } = await prepareDraftAcceptance(props)

  let approved = false
  if (props.approve !== false) {
    const reloaded = await loadFeatureBundle({
      root: props.root,
      featureId: props.featureId,
    })
    await mutateFeatureState({
      activityRoot: props.root,
      featureId: props.featureId,
      stateFile: reloaded.stateFile,
      mutate: (state) => {
        const result = approveDecision({
          feature: reloaded.feature,
          state,
          decisionId: props.draftId,
          approvedBy: acceptedBy,
          ...(props.actor ? { actor: props.actor } : {}),
          ...(props.note ? { note: props.note } : {}),
          ...(props.now ? { now: props.now } : {}),
        })
        return { state: result.state, result: result.approval }
      },
    })
    approved = true
  }

  return {
    featureId: props.featureId,
    draftId: accepted.result.draftId,
    planVersion: accepted.result.planVersion,
    changedSections: accepted.result.changedSections,
    path: accepted.result.path,
    approved,
  }
}

async function prepareDraftAcceptance(props: Parameters<typeof acceptDecisionDraft>[0]) {
  const acceptedBy = props.acceptedBy.trim()
  if (!acceptedBy) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A human acceptor name is required.',
    })
  }
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  if (props.approve !== false) {
    const unresolved = bundle.feature.discovery.openQuestions.filter(
      (question) => question.status === 'open' && question.blocking,
    )
    if (unresolved.length > 0) {
      throw new AgentCenterError({
        code: ERROR_CODES.validationFailed,
        message: `Answer or remove all blocking open questions before accepting and approving: ${unresolved
          .map((question) => question.id)
          .join(', ')}.`,
        details: { openQuestionIds: unresolved.map((question) => question.id) },
      })
    }
  }
  const draftExists = bundle.state.decisions.drafts.some(
    (candidate) => candidate.id === props.draftId && candidate.status === 'draft',
  )
  if (!draftExists) {
    throw new AgentCenterError({
      code: ERROR_CODES.decisionNotFound,
      message: `No open decision draft ${props.draftId} exists in ${props.featureId}.`,
    })
  }

  // Hold the per-feature state lock across the source edit so two accepts cannot
  // interleave and lose a decision.
  const accepted = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.featureId,
    stateFile: bundle.stateFile,
    mutate: async (state) => {
      const current = await loadFeatureBundle({
        root: props.root,
        featureId: props.featureId,
      })
      const draft = state.decisions.drafts.find(
        (candidate) => candidate.id === props.draftId && candidate.status === 'draft',
      )
      if (!draft) {
        throw new AgentCenterError({
          code: ERROR_CODES.decisionNotFound,
          message: `No open decision draft ${props.draftId} exists in ${props.featureId}.`,
        })
      }
      const decisions = buildDecisionsWithDraft({ feature: current.feature, draft })
      const written = await applyFeatureEdit({
        featureDirectory: current.featureDirectory,
        property: 'decisions',
        value: decisions,
      })
      try {
        const reloaded = await loadFeatureBundle({
          root: props.root,
          featureId: props.featureId,
        })
        const validation = validatePlan({
          feature: reloaded.feature,
          state: reloaded.state,
          planVersion: reloaded.planVersion,
        })
        const structural = validation.findings.filter(
          (finding) => finding.severity === 'error' && finding.source !== 'approval',
        )
        if (structural.length > 0) {
          throw new AgentCenterError({
            code: ERROR_CODES.validationFailed,
            message: `Accepting ${draft.id} would leave ${structural.length} validation error(s): ${structural
              .map((finding) => finding.message)
              .join('; ')}`,
            details: { findings: structural },
          })
        }
        const changedSections = changedPlanSections({
          feature: reloaded.feature,
          snapshot: computePlanSections({ feature: current.feature }).sections,
        })
        const nextState: FeatureState = {
          ...state,
          decisions: {
            ...state.decisions,
            drafts: state.decisions.drafts.filter(
              (candidate) => candidate.id !== draft.id,
            ),
          },
        }
        return {
          state: nextState,
          result: {
            planVersion: reloaded.planVersion,
            changedSections,
            path: written.path,
            draftId: draft.id,
          },
        }
      } catch (error) {
        await restoreFeatureSource({ path: written.path, source: written.previousSource })
        throw error
      }
    },
  })
  return { acceptedBy, accepted }
}
