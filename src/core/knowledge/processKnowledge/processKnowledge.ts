import { randomUUID } from 'node:crypto'
import { type KnowledgeModel } from '../../../schemas/knowledge.schema'
import { type ActivityProject } from '../../activity/projectActivity/projectActivity'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { getKnowledgeContext } from '../manageKnowledgeContext/manageKnowledgeContext'
import { knowledgeInstructionsVersion as version } from './utils/prepareKnowledgeBatch'
import type { DatabaseSync } from 'node:sqlite'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'
import { claimKnowledgeBatch } from './utils/claimKnowledgeBatch/claimKnowledgeBatch'
import { commitKnowledgeClaims } from './utils/commitKnowledgeClaims/commitKnowledgeClaims'
import { parseKnowledgeClaims } from './utils/parseKnowledgeClaims/parseKnowledgeClaims'

export type KnowledgeJob = {
  database: DatabaseSync
  project: ActivityProject
  contextId: string
  operation: 'extraction' | 'consolidation'
  key: readonly [string, string, string]
  lease: string
}

export type KnowledgeMetrics = {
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
  const job: KnowledgeJob = {
    database,
    project: props.project,
    contextId: props.contextId,
    operation: props.operation,
    key: jobKey,
    lease,
  }
  const batch = claimKnowledgeBatch({
    job,
    completedOnly: props.completedOnly,
    inputBudget: props.inputBudget,
  })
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
  const metrics: KnowledgeMetrics = {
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
    const { claims } = parseKnowledgeClaims({
      text: response.text,
      operation: props.operation,
      inputs: inputById,
    })
    metrics.durationMs = Math.round(performance.now() - start)
    return commitKnowledgeClaims({
      job,
      batch,
      claims,
      scopes: [...scopes.values()],
      response,
      metrics,
      completeRun,
    })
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
