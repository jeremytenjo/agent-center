import { relative } from 'node:path'
import type {
  KnowledgeClaim,
  KnowledgeRecord,
  KnowledgeSource,
} from '../../../schemas/knowledge.schema'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { readMergeReviewStore } from '../../agents/mergeReview/mergeReviewStore/mergeReviewStore'
import { resolveDecisions } from '../../decisions/resolveDecisions/resolveDecisions'
import {
  projectGitFeatureEvidence,
  projectGitMergeEvidence,
} from '../../activity/gitActivity/gitEvidence/gitEvidence'
import {
  activityKey,
  type ActivityProject,
} from '../../activity/projectActivity/projectActivity'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../database/runTransaction/runTransaction'
import { writeKnowledgeRecord } from '../writeKnowledgeRecord/writeKnowledgeRecord'
import { decisionClaim, evidenceClaim } from './utils/featureClaims/featureClaims'

export type FeatureClaim = KnowledgeClaim & {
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
    ...decisions.decisions.map((item) =>
      decisionClaim({ item, statePath, featureSource, idFor }),
    ),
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
    const claim = evidenceClaim({ entry, feature, state, featureSource })
    if (claim) claims.push(claim)
  })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  return runTransaction({
    database,
    run: () => writeFeatureClaims({ database, props, claims, planVersion, idFor }),
  }).result
}

function writeFeatureClaims(props: {
  database: ReturnType<typeof getDatabase>['database']
  props: { project: ActivityProject; featureId: string; contextId: string }
  claims: FeatureClaim[]
  planVersion: string
  idFor: (key: string) => string
}) {
  const { database, claims, planVersion, idFor } = props
  const request = props.props
  const live = database
    .prepare('SELECT feature_id FROM knowledge_contexts WHERE project_id = ? AND id = ?')
    .get(request.project.projectId, request.contextId)
  if (live?.feature_id !== request.featureId)
    throw new Error('Context ownership changed during refresh.')
  const fingerprint = activityKey({
    parts: ['feature-projection-v1', planVersion, JSON.stringify(claims)],
  })
  const checkpoint = database
    .prepare(`
    SELECT fingerprint FROM knowledge_checkpoints
    WHERE project_id = ? AND context_id = ? AND source = 'knowledge:feature-projection' AND source_id = ?
  `)
    .get(request.project.projectId, request.contextId, request.featureId)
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
        projectId: request.project.projectId,
        contextId: request.contextId,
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
    .run(request.project.projectId, request.contextId, JSON.stringify([...ids]))
  database
    .prepare(`
    INSERT INTO knowledge_checkpoints VALUES (?, ?, 'knowledge:feature-projection', ?, ?)
    ON CONFLICT(project_id, context_id, source, source_id) DO UPDATE SET fingerprint = excluded.fingerprint
  `)
    .run(request.project.projectId, request.contextId, request.featureId, fingerprint)
  return { projected: changed, stale: Number(stale.changes), planVersion }
}
