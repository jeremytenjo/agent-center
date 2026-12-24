import type { KnowledgeSource } from '../../../../../schemas/knowledge.schema'
import type { FeatureState } from '../../../../../schemas/state.schema'
import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import type { resolveDecisions } from '../../../../decisions/resolveDecisions/resolveDecisions'
import type { projectGitFeatureEvidence } from '../../../../activity/gitActivity/gitEvidence/gitEvidence'
import { gitObjectId } from '../../../../activity/gitActivity/contract'
import { hashContent } from '../../../../version/computePlanVersion/computePlanVersion'
import type { FeatureClaim } from '../../projectFeatureKnowledge'

type ResolvedDecision = ReturnType<typeof resolveDecisions>['decisions'][number]
type GitEvidence = ReturnType<typeof projectGitFeatureEvidence>['evidence'][number]

/**
 * A decision as knowledge: approved when a person approved it (or, once
 * superseded, approved the content it had), else recorded or proposed.
 */
export function decisionClaim(props: {
  item: ResolvedDecision
  statePath: string
  featureSource: (key: string) => KnowledgeSource
  idFor: (key: string) => string
}): FeatureClaim {
  const { item, statePath, featureSource, idFor } = props
  const approval =
    (item.approval?.actor === 'human' ? item.approval : undefined) ??
    (item.effectiveStatus === 'superseded'
      ? item.approvalHistory.find(
          (candidate) =>
            candidate.actor === 'human' &&
            (['proposed', 'approved'] as const).some(
              (status) =>
                candidate.contentHash ===
                hashContent({
                  value: { ...item.decision, status, supersededBy: undefined },
                }),
            ),
        )
      : undefined)
  return {
    key: item.decision.id,
    type: 'decision',
    title: item.decision.title,
    description: [item.decision.decision, item.decision.rationale]
      .filter(Boolean)
      .join('\n\n'),
    provenance: approval
      ? 'approved'
      : item.effectiveStatus === 'superseded'
        ? 'recorded'
        : 'proposed',
    status: item.effectiveStatus === 'superseded' ? 'superseded' : 'active',
    supersededBy: item.decision.supersededBy && idFor(item.decision.supersededBy),
    sources: [
      featureSource(item.decision.id),
      ...(approval
        ? [
            {
              kind: 'approval' as const,
              completeness: 'recorded' as const,
              occurredAt: approval.approvedAt,
              reference:
                statePath + '#decision:' + item.decision.id + ':' + approval.contentHash,
            },
          ]
        : []),
    ],
  }
}

/** A verification, evaluation, approval or merge record as knowledge, if it is one. */
export function evidenceClaim(props: {
  entry: GitEvidence
  feature: FeatureDefinition
  state: FeatureState
  featureSource: (key: string) => KnowledgeSource
}): FeatureClaim | undefined {
  const { entry, feature, state, featureSource } = props
  const revision = entry.oid && gitObjectId.test(entry.oid) ? entry.oid : undefined
  const verification = entry.kind === 'task-verified' && Boolean(revision)
  const task = feature.tasks.find((item) => item.id === entry.taskId)
  const evaluation =
    entry.kind === 'evaluation'
      ? state.evaluationRuns.find((run) =>
          entry.sourceRef.endsWith('#evaluation:' + run.runId),
        )
      : undefined
  const kind: KnowledgeSource['kind'] = verification
    ? 'verification'
    : entry.kind === 'evaluation'
      ? 'evaluation'
      : entry.kind.startsWith('merge')
        ? 'merge'
        : entry.kind.endsWith('approved')
          ? 'approval'
          : entry.kind === 'feature-archived'
            ? 'archive'
            : 'feature'
  if (kind === 'feature' || kind === 'archive' || entry.kind === 'decision-approved')
    return
  const description = verification
    ? `Agent Center recorded verification of ${entry.taskId} at ${revision} for plan ${entry.planVersion ?? 'unknown'}.`
    : evaluation
      ? `Evaluation ${evaluation.runId} recorded result ${evaluation.result} for plan ${evaluation.planVersion}.`
      : entry.kind === 'merged'
        ? `Agent Center recorded a local merge into ${entry.targetBranch ?? 'the target branch'}${revision ? ' at ' + revision : ''}.`
        : `Agent Center recorded ${entry.kind.replaceAll('-', ' ')}${entry.planVersion ? ' for plan ' + entry.planVersion : ''}.`
  return {
    key: [entry.kind, entry.sourceRef, entry.occurredAt, revision ?? ''].join(':'),
    type: verification ? 'implementation-outcome' : 'milestone',
    title: verification
      ? 'Verified ' + (task?.title ?? entry.taskId)
      : entry.kind.replaceAll('-', ' '),
    description,
    provenance: verification
      ? 'verified'
      : (kind === 'approval' || entry.kind === 'merge-approved') &&
          entry.actorKind === 'human'
        ? 'approved'
        : 'recorded',
    sources: [
      {
        kind,
        reference: entry.sourceRef,
        completeness: 'recorded',
        revision,
        occurredAt: entry.occurredAt,
      },
      ...(verification && task ? [featureSource(task.id)] : []),
      ...(entry.approvalRef
        ? [
            {
              kind: 'approval' as const,
              reference: entry.approvalRef,
              completeness: 'recorded' as const,
            },
          ]
        : []),
    ],
  }
}
