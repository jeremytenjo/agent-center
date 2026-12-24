import type { DatabaseSync } from 'node:sqlite'
import { activityKey } from '../../../../activity/projectActivity/projectActivity'
import { runTransaction } from '../../../../database/runTransaction/runTransaction'
import {
  consolidationInputs,
  extractionInputs,
  type KnowledgeInput,
} from '../knowledgeInputs'
import {
  knowledgeInstructionsVersion as version,
  prepareKnowledgeBatch,
} from '../prepareKnowledgeBatch'
import type { KnowledgeJob } from '../../processKnowledge'

const leaseDuration = 120_000

/**
 * Selects the next inputs and leases the job to this run, unless another run
 * holds the lease or the same inputs were already processed.
 */
export function claimKnowledgeBatch(props: {
  job: KnowledgeJob
  completedOnly?: boolean
  inputBudget?: number
}) {
  const { job } = props
  return runTransaction({
    database: job.database,
    run: () => {
      const existing = job.database
        .prepare(`
  SELECT status, lease_until, fingerprint FROM knowledge_jobs
  WHERE project_id = ? AND context_id = ? AND operation = ?
`)
        .get(...job.key)
      if (existing?.status === 'running' && Number(existing.lease_until) > Date.now())
        return { skipped: 'running' as const }
      const next = (
        job.operation === 'extraction' ? extractionInputs : consolidationInputs
      )({
        database: job.database,
        project: job.project,
        contextId: job.contextId,
        completedOnly: props.completedOnly,
      })
      const selection = prepareKnowledgeBatch({
        operation: job.operation,
        candidates: next.inputs,
        inputBudget: props.inputBudget,
      })
      const bounded = selection.inputs
      if (!bounded.length) {
        saveCheckpoints({
          database: job.database,
          projectId: job.project.projectId,
          contextId: job.contextId,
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
          job.operation,
          ...bounded.map(
            (input) =>
              input.checkpoint?.fingerprint ??
              input.id + ':' + input.record?.rowKey + ':' + input.record?.revision,
          ),
        ],
      })
      if (existing?.status === 'complete' && existing.fingerprint === fingerprint)
        return { skipped: 'unchanged' as const }
      job.database
        .prepare(`
  INSERT INTO knowledge_jobs
    (project_id, context_id, operation, status, lease, lease_until, fingerprint, attempts)
  VALUES (?, ?, ?, 'running', ?, ?, ?, 1)
  ON CONFLICT(project_id, context_id, operation) DO UPDATE SET
    status = 'running', lease = excluded.lease, lease_until = excluded.lease_until,
    fingerprint = excluded.fingerprint, attempts = knowledge_jobs.attempts + 1
`)
        .run(...job.key, job.lease, Date.now() + leaseDuration, fingerprint)
      job.database
        .prepare(`
    UPDATE knowledge_runs SET status = 'invalidated', finished_at = ?
    WHERE project_id = ? AND context_id = ? AND operation = ? AND status = 'running'
  `)
        .run(new Date().toISOString(), ...job.key)
      job.database
        .prepare(`
    INSERT INTO knowledge_runs(id, project_id, context_id, operation, status, started_at, instruction_version)
    VALUES (?, ?, ?, ?, 'running', ?, ?)
  `)
        .run(job.lease, ...job.key, new Date().toISOString(), version)
      return { ...selection, more: next.more || selection.more }
    },
  }).result
}

export function saveCheckpoints(props: {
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
