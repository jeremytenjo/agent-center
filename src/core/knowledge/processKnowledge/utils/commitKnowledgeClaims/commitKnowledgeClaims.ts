import { runTransaction } from '../../../../database/runTransaction/runTransaction'
import { writeKnowledgeRecord } from '../../../writeKnowledgeRecord/writeKnowledgeRecord'
import type { KnowledgeJob, KnowledgeMetrics } from '../../processKnowledge'
import { saveCheckpoints } from '../claimKnowledgeBatch/claimKnowledgeBatch'
import type { KnowledgeInput } from '../knowledgeInputs'
import type { KnowledgeClaim } from '../parseKnowledgeClaims/parseKnowledgeClaims'
import { knowledgeInstructionsVersion as version } from '../prepareKnowledgeBatch'

type PrivateInput = KnowledgeInput['privateInputs'][number]

/**
 * Writes the claims if this run still holds the job's lease and none of its
 * sources were deleted or changed while the model ran.
 */
export function commitKnowledgeClaims(props: {
  job: KnowledgeJob
  batch: { inputs: KnowledgeInput[]; filtered: KnowledgeInput[]; more: boolean }
  claims: KnowledgeClaim[]
  scopes: PrivateInput[]
  response: { model?: string; provider?: string }
  metrics: KnowledgeMetrics
  completeRun: (input: {
    status: 'complete' | 'failed' | 'invalidated'
    metrics: object
  }) => void
}) {
  const { job, batch, metrics } = props
  const { database } = job
  const projectId = job.project.projectId
  return runTransaction({
    database,
    run: () => {
      const lease = database
        .prepare(`
        SELECT lease, lease_until FROM knowledge_jobs WHERE project_id = ? AND context_id = ? AND operation = ?
      `)
        .get(...job.key)
      if (lease?.lease !== job.lease || Number(lease.lease_until) <= Date.now()) {
        props.completeRun({ status: 'invalidated', metrics })
        return {
          status: 'invalidated' as const,
          processed: 0,
          changed: 0,
          modelCalls: 1,
          metrics,
        }
      }
      assertSourcesCurrent({ job, inputs: batch.inputs, scopes: props.scopes })
      let changed = 0
      const lookup = database.prepare(`
        SELECT processing_json, confidence FROM knowledge_records WHERE project_id = ? AND context_id = ? AND id = ?
      `)
      const linkInput = database.prepare(
        'INSERT OR IGNORE INTO knowledge_consolidation_inputs VALUES (?, ?)',
      )
      const consolidationKeys = batch.inputs.flatMap((input) =>
        input.record ? [input.record.rowKey] : [],
      )
      metrics.generated = props.claims.length
      metrics.deduplicated = 0
      props.claims.forEach((claim) => {
        const prior = lookup.get(projectId, job.contextId, claim.id)
        if (prior) metrics.deduplicated = (metrics.deduplicated ?? 0) + 1
        if (prior && job.operation === 'consolidation') return
        const written = writeKnowledgeRecord({
          database,
          projectId,
          contextId: job.contextId,
          ...claim,
          confidence: prior?.confidence === 'medium' ? 'medium' : claim.confidence,
          status: 'active',
          processing: prior
            ? JSON.parse(String(prior.processing_json))
            : {
                version,
                operation: job.operation,
                model: props.response.model,
                provider: props.response.provider,
              },
          privateInputs: props.scopes,
        })
        changed += written.changed
        consolidationKeys.forEach((inputKey) =>
          linkInput.run(written.recordKey, inputKey),
        )
      })
      saveCheckpoints({
        database,
        projectId,
        contextId: job.contextId,
        inputs: [...batch.inputs, ...batch.filtered],
      })
      database
        .prepare(`
        UPDATE knowledge_jobs SET status = 'complete', lease = NULL, lease_until = 0, metrics_json = ?
        WHERE project_id = ? AND context_id = ? AND operation = ? AND lease = ?
      `)
        .run(JSON.stringify(metrics), ...job.key, job.lease)
      props.completeRun({ status: 'complete', metrics })
      if (changed)
        database
          .prepare(
            'UPDATE knowledge_contexts SET updated_at = ? WHERE project_id = ? AND id = ?',
          )
          .run(new Date().toISOString(), projectId, job.contextId)
      return {
        status: 'complete' as const,
        processed: batch.inputs.length,
        changed,
        modelCalls: 1,
        more: job.operation === 'extraction' && batch.more,
        consolidationWindowTruncated: job.operation === 'consolidation' && batch.more,
        metrics,
      }
    },
  }).result
}

function assertSourcesCurrent(props: {
  job: KnowledgeJob
  inputs: KnowledgeInput[]
  scopes: PrivateInput[]
}) {
  const { database } = props.job
  const projectId = props.job.project.projectId
  const tombstone = database.prepare(`
        SELECT 1 FROM activity_conversation_deletions
        WHERE project_id = ? AND conversation_id = ? AND (feature_scope = ? OR conversation_id LIKE 'external:%')
      `)
  if (
    props.scopes.some((scope) =>
      tombstone.get(projectId, scope.conversationId, scope.featureScope),
    )
  )
    throw new Error(
      'Knowledge source was deleted while model processing was in progress.',
    )
  const current = database.prepare(`
        SELECT revision FROM knowledge_records WHERE project_id = ? AND context_id = ? AND row_key = ?
      `)
  if (
    props.inputs.some(
      (input) =>
        input.record &&
        current.get(projectId, props.job.contextId, input.record.rowKey)?.revision !==
          input.record.revision,
    )
  )
    throw new Error(
      'Knowledge changed during consolidation. Retry with the updated sources.',
    )
}
