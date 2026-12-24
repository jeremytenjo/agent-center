import type { ActivityEventInput } from '../../../../../schemas/activity.schema'
import type { FeatureState } from '../../../../../schemas/state.schema'
import { activityKey } from '../../../projectActivity/projectActivity'

/** Activity events for every approval and decision request recorded in a feature's state. */
export function approvalEvents(props: { state: FeatureState }): {
  events: ActivityEventInput[]
} {
  const featureId = props.state.featureId
  const approvals = [
    ...props.state.plan.approvals.map((approval) => ({
      kind: 'plan',
      scope: approval.planVersion,
      at: approval.approvedAt,
      planVersion: approval.planVersion,
    })),
    ...props.state.sectionApprovals.map((approval) => ({
      kind: 'section',
      scope: approval.section,
      at: approval.approvedAt,
      planVersion: approval.planVersion,
    })),
    ...props.state.rubrics.approvals.map((approval) => ({
      kind: 'rubric',
      scope: approval.rubricId,
      at: approval.approvedAt,
      planVersion: approval.planVersion,
    })),
    ...props.state.decisions.approvals.map((approval) => ({
      kind: 'decision',
      scope: approval.decisionId,
      at: approval.approvedAt,
      planVersion: undefined,
    })),
  ]
  const events = approvals.map((approval): ActivityEventInput => ({
    version: 1,
    source: 'feature-state',
    featureId,
    planVersion: approval.planVersion,
    sourceId: activityKey({
      parts: [
        featureId,
        approval.kind,
        approval.scope,
        approval.at,
        approval.planVersion ?? '',
      ],
    }),
    type: 'approval_resolved',
    occurredAt: approval.at,
    reference: { kind: 'feature_approval', id: approval.scope },
    metadata: { kind: approval.kind, status: 'approved' },
  }))
  props.state.decisions.drafts.forEach((draft) => {
    const common = {
      version: 1 as const,
      source: 'feature-state',
      featureId,
      planVersion: draft.basedOnPlanVersion,
      reference: { kind: 'feature_approval' as const, id: draft.id },
    }
    events.push({
      ...common,
      agentId: draft.author.agentId,
      sourceId: activityKey({
        parts: [featureId, draft.id, draft.createdAt, 'decision-request'],
      }),
      type: 'approval_requested',
      occurredAt: draft.createdAt,
      metadata: { kind: 'decision' },
    })
    if (draft.status === 'rejected' && draft.reviewedAt)
      events.push({
        ...common,
        sourceId: activityKey({
          parts: [featureId, draft.id, draft.reviewedAt, 'decision-rejected'],
        }),
        type: 'approval_resolved',
        occurredAt: draft.reviewedAt,
        metadata: { kind: 'decision', status: 'rejected' },
      })
  })
  return { events }
}
