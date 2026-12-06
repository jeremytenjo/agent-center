import { randomUUID } from 'node:crypto'
import {
  knowledgeModelOutputSchema,
  type KnowledgeModel,
  type KnowledgeRecord,
} from '../../../schemas/knowledge.schema'
import { redactActivityText } from '../../activity/conversationContext/conversationContext'
import {
  activityKey,
  type ActivityProject,
} from '../../activity/projectActivity/projectActivity'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../database/runTransaction/runTransaction'
import { getKnowledgeContext } from '../manageKnowledgeContext/manageKnowledgeContext'
import { writeKnowledgeRecord } from '../writeKnowledgeRecord/writeKnowledgeRecord'
import { consolidationInputs, extractionInputs } from './utils/knowledgeInputs'

import {
  knowledgeInstructionsVersion as version,
  prepareKnowledgeBatch,
  validateKnowledgeCitations,
} from './utils/prepareKnowledgeBatch'
import type { KnowledgeInput } from './utils/knowledgeInputs'
import type { DatabaseSync } from 'node:sqlite'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'

const leaseDuration = 120_000

function saveCheckpoints(props: {
  database: DatabaseSync
  projectId: string
  contextId: string
  inputs: KnowledgeInput[]
}) {
  const query = props.database.prepare(`
    INSERT INTO knowledge_checkpoints VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(project_id, context_id, source, source_id) DO UPDATE SET fingerprint = excluded.fingerprint
  `)
  props.inputs.forEach((input) => {
    if (input.checkpoint)
      query.run(
        props.projectId,
        props.contextId,
        input.checkpoint.source,
        input.checkpoint.sourceId,
        input.checkpoint.fingerprint,
      )
  })
}

export async function processKnowledge(props: {
  project: ActivityProject
  contextId: string
  operation: 'extraction' | 'consolidation'
  authorizeModelUse: boolean
  completedOnly?: boolean
  inputBudget?: number
  model: KnowledgeModel
}) {
  if (!props.authorizeModelUse || readBoundFeature().featureId)
    throw new Error(
      'Knowledge model processing requires explicit project-level authorization.',
    )
  getKnowledgeContext(props)
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const jobKey = [props.project.projectId, props.contextId, props.operation] as const
  const lease = randomUUID()
  const start = performance.now()
  const completeRun = (input: {
    status: 'complete' | 'failed' | 'invalidated'
    metrics: object
  }) =>
    database
      .prepare(`
      UPDATE knowledge_runs SET status = ?, finished_at = ?, metrics_json = ? WHERE id = ?
    `)
      .run(input.status, new Date().toISOString(), JSON.stringify(input.metrics), lease)
  const batch = runTransaction({
    database,
    run: () => {
      const job = database
        .prepare(`
      SELECT status, lease_until, fingerprint FROM knowledge_jobs
      WHERE project_id = ? AND context_id = ? AND operation = ?
    `)
        .get(...jobKey)
      if (job?.status === 'running' && Number(job.lease_until) > Date.now())
        return { skipped: 'running' as const }
      const next = (
        props.operation === 'extraction' ? extractionInputs : consolidationInputs
      )({
        database,
        project: props.project,
        contextId: props.contextId,
        completedOnly: props.completedOnly,
      })
      const selection = prepareKnowledgeBatch({
        operation: props.operation,
        candidates: next.inputs,
        inputBudget: props.inputBudget,
      })
      const bounded = selection.inputs
      if (!bounded.length) {
        saveCheckpoints({
          database,
          projectId: props.project.projectId,
          contextId: props.contextId,
          inputs: selection.filtered,
        })
        return {
          skipped: 'unchanged' as const,
          filteredCount: selection.filtered.length,
          more: next.more,
        }
      }
      const fingerprint = activityKey({
        parts: [
          version,
          props.operation,
          ...bounded.map(
            (input) =>
              input.checkpoint?.fingerprint ??
              input.id + ':' + input.record?.rowKey + ':' + input.record?.revision,
          ),
        ],
      })
      if (job?.status === 'complete' && job.fingerprint === fingerprint)
        return { skipped: 'unchanged' as const }
      database
        .prepare(`
      INSERT INTO knowledge_jobs
        (project_id, context_id, operation, status, lease, lease_until, fingerprint, attempts)
      VALUES (?, ?, ?, 'running', ?, ?, ?, 1)
      ON CONFLICT(project_id, context_id, operation) DO UPDATE SET
        status = 'running', lease = excluded.lease, lease_until = excluded.lease_until,
        fingerprint = excluded.fingerprint, attempts = knowledge_jobs.attempts + 1
    `)
        .run(...jobKey, lease, Date.now() + leaseDuration, fingerprint)
      database
        .prepare(`
        UPDATE knowledge_runs SET status = 'invalidated', finished_at = ?
        WHERE project_id = ? AND context_id = ? AND operation = ? AND status = 'running'
      `)
        .run(new Date().toISOString(), ...jobKey)
      database
        .prepare(`
        INSERT INTO knowledge_runs(id, project_id, context_id, operation, status, started_at, instruction_version)
        VALUES (?, ?, ?, ?, 'running', ?, ?)
      `)
        .run(lease, ...jobKey, new Date().toISOString(), version)
      return { ...selection, more: next.more || selection.more }
    },
  }).result
  if (!('inputs' in batch))
    return {
      status: batch.skipped,
      processed: 0,
      changed: 0,
      modelCalls: 0,
      filtered: batch.filteredCount ?? 0,
      more: batch.more ?? false,
    }
  const inputById = new Map(batch.inputs.map((input) => [input.id, input]))
  const scopes = new Map(
    batch.inputs
      .flatMap((input) => input.privateInputs)
      .map((scope) => [
        JSON.stringify([scope.featureScope, scope.conversationId]),
        scope,
      ]),
  )
  const prompt = batch.prompt
  const metrics: {
    sources: number
    inputBytes: number
    modelCalls: number
    durationMs?: number
    outputBytes?: number
    provider?: string
    model?: string
    inputTokens?: number
    outputTokens?: number
    cachedTokens?: number
    mechanism?: 'api' | 'authenticated-cli'
    instructionVersion: number
    filtered: number
    generated?: number
    deduplicated?: number
  } = {
    sources: batch.inputs.length,
    inputBytes: Buffer.byteLength(prompt),
    modelCalls: 1,
    instructionVersion: version,
    filtered: batch.filtered.length,
  }
  try {
    const response = await props.model({ operation: props.operation, prompt })
    metrics.outputBytes = Buffer.byteLength(response.text)
    metrics.provider = response.provider
    metrics.model = response.model
    metrics.inputTokens = response.inputTokens
    metrics.outputTokens = response.outputTokens
    metrics.cachedTokens = response.cachedTokens
    metrics.mechanism = response.mechanism
    if (metrics.outputBytes > 100_000)
      throw new Error('Knowledge model output exceeded the size limit.')
    const json = response.text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1')
    const parsed = knowledgeModelOutputSchema.safeParse(JSON.parse(json))
    if (!parsed.success)
      throw new Error('Knowledge model output did not match the claim contract.')
    const prepared = parsed.data.claims.map((claim) => {
      const { cited } = validateKnowledgeCitations({
        citations: claim.citations,
        inputs: inputById,
      })
      const sources = cited.flatMap((input) => input.sources)
      const provenance: KnowledgeRecord['provenance'] =
        props.operation === 'extraction' &&
        claim.interpretation === 'request' &&
        ['intent', 'problem', 'requirement'].includes(claim.type) &&
        sources.every((source) => source.role === 'user')
          ? 'explicit-request'
          : claim.interpretation === 'proposal' && props.operation === 'extraction'
            ? 'proposed'
            : 'inferred'
      const title = redactActivityText({ text: claim.title }).text
      const description = redactActivityText({ text: claim.description }).text
      const id = activityKey({
        parts: [
          'derived',
          claim.type,
          provenance,
          title.trim().replace(/\s+/g, ' '),
          description.trim().replace(/\s+/g, ' '),
          ...(claim.type === 'decision'
            ? [...new Set(sources.map((source) => source.reference))].sort()
            : []),
        ],
      })
      return {
        id,
        type: claim.type,
        title,
        description,
        provenance,
        confidence: claim.confidence,
        sources,
      }
    })
    metrics.durationMs = Math.round(performance.now() - start)
    return runTransaction({
      database,
      run: () => {
        const job = database
          .prepare(`
        SELECT lease, lease_until FROM knowledge_jobs WHERE project_id = ? AND context_id = ? AND operation = ?
      `)
          .get(...jobKey)
        if (job?.lease !== lease || Number(job.lease_until) <= Date.now()) {
          completeRun({ status: 'invalidated', metrics })
          return {
            status: 'invalidated' as const,
            processed: 0,
            changed: 0,
            modelCalls: 1,
            metrics,
          }
        }
        const tombstone = database.prepare(`
        SELECT 1 FROM activity_conversation_deletions
        WHERE project_id = ? AND conversation_id = ? AND (feature_scope = ? OR conversation_id LIKE 'external:%')
      `)
        if (
          [...scopes.values()].some((scope) =>
            tombstone.get(
              props.project.projectId,
              scope.conversationId,
              scope.featureScope,
            ),
          )
        )
          throw new Error(
            'Knowledge source was deleted while model processing was in progress.',
          )
        const current = database.prepare(`
        SELECT revision FROM knowledge_records WHERE project_id = ? AND context_id = ? AND row_key = ?
      `)
        if (
          batch.inputs.some(
            (input) =>
              input.record &&
              current.get(props.project.projectId, props.contextId, input.record.rowKey)
                ?.revision !== input.record.revision,
          )
        )
          throw new Error(
            'Knowledge changed during consolidation. Retry with the updated sources.',
          )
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
        metrics.generated = prepared.length
        metrics.deduplicated = 0
        prepared.forEach((claim) => {
          const prior = lookup.get(props.project.projectId, props.contextId, claim.id)
          if (prior) metrics.deduplicated = (metrics.deduplicated ?? 0) + 1
          if (prior && props.operation === 'consolidation') return
          const written = writeKnowledgeRecord({
            database,
            projectId: props.project.projectId,
            contextId: props.contextId,
            ...claim,
            confidence: prior?.confidence === 'medium' ? 'medium' : claim.confidence,
            status: 'active',
            processing: prior
              ? JSON.parse(String(prior.processing_json))
              : {
                  version,
                  operation: props.operation,
                  model: response.model,
                  provider: response.provider,
                },
            privateInputs: [...scopes.values()],
          })
          changed += written.changed
          consolidationKeys.forEach((inputKey) =>
            linkInput.run(written.recordKey, inputKey),
          )
        })
        saveCheckpoints({
          database,
          projectId: props.project.projectId,
          contextId: props.contextId,
          inputs: [...batch.inputs, ...batch.filtered],
        })
        database
          .prepare(`
        UPDATE knowledge_jobs SET status = 'complete', lease = NULL, lease_until = 0, metrics_json = ?
        WHERE project_id = ? AND context_id = ? AND operation = ? AND lease = ?
      `)
          .run(JSON.stringify(metrics), ...jobKey, lease)
        completeRun({ status: 'complete', metrics })
        if (changed)
          database
            .prepare(
              'UPDATE knowledge_contexts SET updated_at = ? WHERE project_id = ? AND id = ?',
            )
            .run(new Date().toISOString(), props.project.projectId, props.contextId)
        return {
          status: 'complete' as const,
          processed: batch.inputs.length,
          changed,
          modelCalls: 1,
          more: props.operation === 'extraction' && batch.more,
          consolidationWindowTruncated: props.operation === 'consolidation' && batch.more,
          metrics,
        }
      },
    }).result
  } catch {
    metrics.durationMs = Math.round(performance.now() - start)
    database
      .prepare(`
      UPDATE knowledge_jobs SET status = 'failed', lease = NULL, lease_until = 0, metrics_json = ?
      WHERE project_id = ? AND context_id = ? AND operation = ? AND lease = ?
    `)
      .run(JSON.stringify(metrics), ...jobKey, lease)
    completeRun({ status: 'failed', metrics })
    throw new Error(
      'Knowledge model processing failed. Check the selected model or retry the same context.',
    )
  }
}
