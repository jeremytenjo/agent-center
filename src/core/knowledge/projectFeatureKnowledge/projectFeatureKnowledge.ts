import { relative } from 'node:path'
import type {
  KnowledgeClaim,
  KnowledgeRecord,
  KnowledgeSource,
} from '../../../schemas/knowledge.schema'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { readMergeReviewStore } from '../../agents/mergeReview/mergeReviewStore/mergeReviewStore'
import { hashContent } from '../../version/computePlanVersion/computePlanVersion'
import { resolveDecisions } from '../../decisions/resolveDecisions/resolveDecisions'
import {
  projectGitFeatureEvidence,
  projectGitMergeEvidence,
} from '../../activity/gitActivity/gitEvidence/gitEvidence'
import { gitObjectId } from '../../activity/gitActivity/contract'
import {
  activityKey,
  type ActivityProject,
} from '../../activity/projectActivity/projectActivity'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../database/runTransaction/runTransaction'
import { writeKnowledgeRecord } from '../writeKnowledgeRecord/writeKnowledgeRecord'

type FeatureClaim = KnowledgeClaim & {
  key: string
  sources: KnowledgeSource[]
  provenance: KnowledgeRecord['provenance']
  status?: KnowledgeRecord['status']
  supersededBy?: string
}

export async function projectFeatureKnowledge(props: {
  project: ActivityProject
  featureId: string
  contextId: string
}) {
  const { feature, state, entryFile, stateFile, planVersion } = await loadFeatureBundle({
    root: props.project.repositoryRoot,
    featureId: props.featureId,
  })
  const sourcePath = relative(props.project.repositoryRoot, entryFile)
  const statePath = relative(props.project.repositoryRoot, stateFile)
  const featureSource = (key: string): KnowledgeSource => ({
    kind: 'feature',
    reference: sourcePath + '#' + key,
    completeness: 'recorded',
  })
  const idFor = (key: string) => activityKey({ parts: ['feature', props.featureId, key] })
  const recorded = (claim: KnowledgeClaim & { key: string }): FeatureClaim => ({
    ...claim,
    provenance: 'recorded',
    sources: [featureSource(claim.key)],
  })
  const decisions = resolveDecisions({ feature, state })
  const claims: FeatureClaim[] = [
    recorded({
      key: 'intent',
      type: 'intent',
      title: feature.title,
      description: feature.discovery.desiredOutcome || feature.description,
    }),
    recorded({
      key: 'problem',
      type: 'problem',
      title: 'Problem statement',
      description: feature.discovery.problem,
    }),
    ...feature.requirements.map((item) =>
      recorded({
        key: item.id,
        type: 'requirement',
        title: item.title,
        description: item.description,
      }),
    ),
    ...feature.acceptanceCriteria.map((item) =>
      recorded({
        key: item.id,
        type: 'requirement',
        title: 'Acceptance criterion ' + item.id,
        description: item.description,
      }),
    ),
    ...feature.discovery.evidence.map((item) =>
      recorded({
        key: item.id,
        type: 'discovery',
        title: 'Discovery evidence ' + item.id,
        description: item.description,
      }),
    ),
    ...feature.discovery.openQuestions
      .filter((item) => item.status === 'open')
      .map((item) =>
        recorded({
          key: item.id,
          type: 'unresolved-question',
          title: 'Open question ' + item.id,
          description: item.question,
        }),
      ),
    ...feature.discovery.constraints.map((constraint) =>
      recorded({
        key: 'constraint:' + activityKey({ parts: [constraint] }),
        type: 'limitation',
        title: 'Discovery constraint',
        description: constraint,
      }),
    ),
    ...decisions.decisions.map((item): FeatureClaim => {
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
                    statePath +
                    '#decision:' +
                    item.decision.id +
                    ':' +
                    approval.contentHash,
                },
              ]
            : []),
        ],
      }
    }),
    ...decisions.openDrafts.map((draft): FeatureClaim => ({
      key: 'draft:' + draft.id,
      type: 'decision',
      title: draft.content.title,
      description: draft.content.decision,
      provenance: 'proposed',
      sources: [
        {
          kind: 'feature',
          reference: statePath + '#decision-draft:' + draft.id,
          completeness: 'recorded',
        },
      ],
    })),
  ]
  state.archive?.events.forEach((event, index) => {
    claims.push({
      key: 'archive:' + index,
      type: 'milestone',
      title: event.action === 'archived' ? 'Feature archived' : 'Feature unarchived',
      description: event.reason,
      provenance: 'recorded',
      sources: [
        {
          kind: 'archive',
          reference: statePath + '#archive:' + index,
          completeness: 'recorded',
          occurredAt: event.at,
        },
      ],
    })
  })
  const reviews = await readMergeReviewStore({ root: props.project.repositoryRoot })
  const evidence = [
    ...projectGitFeatureEvidence({ state, sourceKey: statePath }).evidence,
    ...projectGitMergeEvidence({ reviews: reviews.reviews, featureId: props.featureId })
      .evidence,
  ]
  evidence.forEach((entry) => {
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
    claims.push({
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
    })
  })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  return runTransaction({
    database,
    run: () => {
      const live = database
        .prepare(
          'SELECT feature_id FROM knowledge_contexts WHERE project_id = ? AND id = ?',
        )
        .get(props.project.projectId, props.contextId)
      if (live?.feature_id !== props.featureId)
        throw new Error('Context ownership changed during refresh.')
      const fingerprint = activityKey({
        parts: ['feature-projection-v1', planVersion, JSON.stringify(claims)],
      })
      const checkpoint = database
        .prepare(`
        SELECT fingerprint FROM knowledge_checkpoints
        WHERE project_id = ? AND context_id = ? AND source = 'knowledge:feature-projection' AND source_id = ?
      `)
        .get(props.project.projectId, props.contextId, props.featureId)
      if (checkpoint?.fingerprint === fingerprint)
        return { projected: 0, stale: 0, planVersion }
      const ids = new Set<string>()
      let changed = 0
      claims
        .filter((claim) => claim.title.trim() && claim.description.trim())
        .forEach((claim) => {
          const id = idFor(claim.key)
          ids.add(id)
          changed += writeKnowledgeRecord({
            database,
            projectId: props.project.projectId,
            contextId: props.contextId,
            id,
            type: claim.type,
            title: claim.title,
            description: claim.description,
            sources: claim.sources,
            confidence: claim.provenance === 'proposed' ? 'medium' : 'high',
            provenance: claim.provenance,
            status: claim.status ?? 'active',
            supersededBy: claim.supersededBy,
            processing: { operation: 'projection', version: 1 },
            replaceSources: true,
          }).changed
        })
      const stale = database
        .prepare(`
      DELETE FROM knowledge_records WHERE project_id = ? AND context_id = ?
        AND json_extract(processing_json, '$.operation') = 'projection'
        AND EXISTS (SELECT 1 FROM knowledge_sources WHERE record_key = row_key AND kind <> 'git')
        AND id NOT IN (SELECT value FROM json_each(?))
    `)
        .run(props.project.projectId, props.contextId, JSON.stringify([...ids]))
      database
        .prepare(`
        INSERT INTO knowledge_checkpoints VALUES (?, ?, 'knowledge:feature-projection', ?, ?)
        ON CONFLICT(project_id, context_id, source, source_id) DO UPDATE SET fingerprint = excluded.fingerprint
      `)
        .run(props.project.projectId, props.contextId, props.featureId, fingerprint)
      return { projected: changed, stale: Number(stale.changes), planVersion }
    },
  }).result
}
