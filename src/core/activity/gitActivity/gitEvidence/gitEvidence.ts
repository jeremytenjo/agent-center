import { z } from 'zod'
import type { DatabaseSync } from 'node:sqlite'
import type { FeatureState } from '../../../../schemas/state.schema'
import type { MergeReview } from '../../../agents/mergeReview/mergeReviewStore/mergeReviewStore'
import { activityKey } from '../../projectActivity/projectActivity'
import { gitObjectId } from '../contract'

export const gitFeatureEvidenceSchema = z
  .object({
    featureId: z.string().min(1),
    kind: z.enum([
      'plan-approved',
      'section-approved',
      'rubric-approved',
      'decision-approved',
      'task-claimed',
      'task-reviewed',
      'task-verified',
      'evaluation',
      'feature-agent',
      'feature-archived',
      'merge-reviewed',
      'merge-approved',
      'merged',
    ]),
    occurredAt: z.string(),
    sourceRef: z.string().min(1),
    oid: z.string().optional(),
    taskId: z.string().optional(),
    planVersion: z.string().optional(),
    actor: z.string().optional(),
    actorKind: z.enum(['human', 'agent']).optional(),
    agentId: z.string().optional(),
    workspace: z.string().optional(),
    session: z.string().optional(),
    baseRevision: z.string().optional(),
    targetBranch: z.string().optional(),
    previousOid: z.string().optional(),
    strategy: z.literal('fast-forward').optional(),
    revisions: z
      .array(z.object({ taskId: z.string(), revision: z.string() }).strict())
      .optional(),
    approvalRef: z.string().optional(),
    revisionKey: z.string().optional(),
  })
  .strict()

export type GitFeatureEvidence = z.infer<typeof gitFeatureEvidenceSchema>

export function projectGitFeatureEvidence(props: {
  state: FeatureState
  sourceKey: string
}) {
  const featureId = props.state.featureId
  const evidence: GitFeatureEvidence[] = []
  const sourceRef = props.sourceKey
  props.state.plan.approvals.forEach((entry) =>
    evidence.push({
      featureId,
      kind: 'plan-approved',
      occurredAt: entry.approvedAt,
      sourceRef: sourceRef + '#plan:' + entry.planVersion,
      planVersion: entry.planVersion,
      actor: entry.approvedBy,
      actorKind: entry.actor,
    }),
  )
  props.state.sectionApprovals.forEach((entry) =>
    evidence.push({
      featureId,
      kind: 'section-approved',
      occurredAt: entry.approvedAt,
      sourceRef: sourceRef + '#section:' + entry.section,
      planVersion: entry.planVersion,
      actor: entry.approvedBy,
      actorKind: entry.actor,
    }),
  )
  props.state.rubrics.approvals.forEach((entry) =>
    evidence.push({
      featureId,
      kind: 'rubric-approved',
      occurredAt: entry.approvedAt,
      sourceRef: sourceRef + '#rubric:' + entry.rubricId + ':' + entry.contentHash,
      planVersion: entry.planVersion,
      actor: entry.approvedBy,
      actorKind: entry.actor,
    }),
  )
  props.state.decisions.approvals.forEach((entry) =>
    evidence.push({
      featureId,
      kind: 'decision-approved',
      occurredAt: entry.approvedAt,
      sourceRef: sourceRef + '#decision:' + entry.decisionId + ':' + entry.contentHash,
      actor: entry.approvedBy,
      actorKind: entry.actor,
    }),
  )
  props.state.archive?.events
    .filter((entry) => entry.action === 'archived')
    .forEach((entry) =>
      evidence.push({
        featureId,
        kind: 'feature-archived',
        occurredAt: entry.at,
        sourceRef: sourceRef + '#archive',
        actor: entry.actor,
      }),
    )
  props.state.featureAgents?.forEach((agent) => {
    if (agent.worktreeBranch)
      evidence.push({
        featureId,
        kind: 'feature-agent',
        occurredAt: agent.createdAt,
        sourceRef: sourceRef + '#agent:' + agent.id,
        agentId: agent.id,
        workspace: agent.worktreeBranch,
      })
  })
  Object.entries(props.state.tasks).forEach(([taskId, task]) => {
    const base = {
      featureId,
      taskId,
      sourceRef: sourceRef + '#task:' + taskId,
      planVersion: task.planVersion,
    }
    if (task.claimedAt && task.claimSession)
      evidence.push({
        ...base,
        kind: 'task-claimed',
        occurredAt: task.claimedAt,
        session: task.claimSession,
        actor: task.claimedBy,
        baseRevision: task.baseRevision,
      })
    if (task.reviewedAt)
      evidence.push({
        ...base,
        kind: 'task-reviewed',
        occurredAt: task.reviewedAt,
        session: task.reviewSession,
        actor: task.reviewedBy,
      })
    if (task.verifiedAt && task.verifiedRevision)
      evidence.push({
        ...base,
        kind: 'task-verified',
        occurredAt: task.verifiedAt,
        oid: task.verifiedRevision,
        actor: task.verifiedBy,
        baseRevision: task.implementationBaseRevision ?? task.baseRevision,
      })
  })
  props.state.evaluationRuns.forEach((run) =>
    evidence.push({
      featureId,
      kind: 'evaluation',
      occurredAt: run.recordedAt,
      sourceRef: sourceRef + '#evaluation:' + run.runId,
      planVersion: run.planVersion,
      actor: run.evaluatedBy,
      oid: run.gitRevision,
    }),
  )
  return { evidence }
}

export function projectGitMergeEvidence(props: {
  reviews: MergeReview[]
  featureId?: string
}) {
  const evidence = props.reviews
    .filter((review) => !props.featureId || review.featureId === props.featureId)
    .flatMap((review) => {
      const sourceRef = '.agent-center/merge-reviews.json#' + review.id
      const base = {
        featureId: review.featureId,
        sourceRef,
        planVersion: review.planVersion,
        targetBranch: review.targetBranch,
        revisions: review.revisions,
        revisionKey: review.revisionKey,
      }
      const records: GitFeatureEvidence[] = [
        {
          ...base,
          kind: 'merge-reviewed',
          occurredAt: review.createdAt,
          agentId: review.agentId,
        },
      ]
      const approval = review.approval
      if (approval)
        records.push({
          ...base,
          kind: 'merge-approved',
          occurredAt: approval.approvedAt,
          sourceRef: sourceRef + '#approval:' + approval.approvedAt,
          planVersion: approval.planVersion,
          revisionKey: approval.revisionKey,
          actor: approval.approvedBy,
          actorKind: 'human',
        })
      if (review.status === 'merged' && review.mergedAt && review.mergedRevision)
        records.push({
          ...base,
          kind: 'merged',
          occurredAt: review.mergedAt,
          oid: review.mergedRevision,
          previousOid: review.mergeOperation?.previousTargetRevision,
          strategy: review.mergeOperation?.strategy,
          approvalRef:
            review.mergeOperation &&
            approval?.planVersion === review.planVersion &&
            approval?.revisionKey === review.revisionKey
              ? sourceRef + '#approval:' + approval.approvedAt
              : undefined,
        })
      return records
    })
  return { evidence }
}

export function writeGitFeatureEvidence(props: {
  database: DatabaseSync
  projectId: string
  evidence: GitFeatureEvidence[]
}) {
  const insert = props.database.prepare(
    'INSERT OR IGNORE INTO activity_git_feature_evidence VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
  props.evidence.forEach((entry) => {
    if (!Number.isFinite(Date.parse(entry.occurredAt))) return
    const occurredAt = new Date(entry.occurredAt).toISOString()
    const oid = entry.oid && gitObjectId.test(entry.oid) ? entry.oid : null
    const encoded = JSON.stringify(entry)
    insert.run(
      props.projectId,
      activityKey({ parts: [encoded] }),
      entry.featureId,
      entry.kind,
      occurredAt,
      oid,
      entry.sourceRef,
      encoded,
    )
  })
}
