import type { DatabaseSync } from 'node:sqlite'
import type { GenerationInput } from '../../../../../../../schemas/contentGeneration.schema'
import { runTransaction } from '../../../../../../../core/database/runTransaction/runTransaction'
import { contentError } from '../../../contentRepository/utils/contentFiles'
import { abandonedAfter } from '../../contentGenerationRuns/contentGenerationRuns'
import type { prepareContentGeneration } from '../../prepareContentGeneration/prepareContentGeneration'

type Prepared = Awaited<ReturnType<typeof prepareContentGeneration>>
const retention = 30 * 24 * 60 * 60_000

/**
 * In one transaction: settles abandoned runs, prunes old ones, checks the
 * sources still exist, and starts a run unless an identical one exists, which it returns.
 */
export function claimGenerationRun(props: {
  database: DatabaseSync
  projectId: string
  id: string
  jobKey: string
  now: number
  prepared: Prepared
  input: GenerationInput
}) {
  const { database, projectId, id, jobKey, now, prepared } = props
  return runTransaction({
    database,
    run: () => {
      database
        .prepare(`
    UPDATE content_generation_runs SET state = CASE state WHEN 'saving' THEN 'draft' ELSE 'failed' END,
    updated_at = ? WHERE project_id = ? AND state IN ('running', 'saving') AND updated_at < ?
  `)
        .run(now, projectId, now - abandonedAfter)
      database
        .prepare(`
    DELETE FROM content_generation_runs WHERE project_id = ?
    AND state NOT IN ('running', 'saving', 'saved') AND updated_at < ?
  `)
        .run(projectId, now - retention)
      database
        .prepare(`
    DELETE FROM content_generation_runs WHERE rowid IN (
      SELECT rowid FROM content_generation_runs WHERE project_id = ?
      AND state IN ('draft', 'failed', 'invalidated') ORDER BY updated_at DESC LIMIT -1 OFFSET 100
    )
  `)
        .run(projectId)
      const sourceStatus = database
        .prepare(`
    SELECT count(DISTINCT id) AS current FROM knowledge_records
    WHERE project_id = ? AND status = 'active' AND id IN (SELECT value FROM json_each(?))
  `)
        .get(projectId, JSON.stringify(prepared.evidence.sourceReferences.records))
      const deleted = database
        .prepare(`
    SELECT 1 FROM activity_conversation_deletions tombstone
    JOIN json_each(?) reference ON json_extract(reference.value, '$.id') = tombstone.conversation_id
    WHERE tombstone.project_id = ? AND (
      tombstone.feature_scope = COALESCE(json_extract(reference.value, '$.featureId'), '')
      OR tombstone.conversation_id LIKE 'external:%'
    ) LIMIT 1
  `)
        .get(JSON.stringify(prepared.evidence.sourceReferences.conversations), projectId)
      if (
        deleted ||
        Number(sourceStatus?.current) !==
          prepared.evidence.sourceReferences.records.length
      )
        contentError({ message: 'Sources changed before this generation could start.' })
      const existing = database
        .prepare(`
    SELECT state, id FROM content_generation_runs WHERE project_id = ? AND job_key = ?
    AND state IN ('running', 'draft', 'saving', 'saved') ORDER BY updated_at DESC LIMIT 1
  `)
        .get(projectId, jobKey)
      if (existing) return existing
      database
        .prepare(`
    INSERT INTO content_generation_runs
      (project_id, id, job_key, state, started_at, updated_at, inputs)
    VALUES (?, ?, ?, 'running', ?, ?, ?)
  `)
        .run(
          projectId,
          id,
          jobKey,
          now,
          now,
          JSON.stringify({
            ...prepared.evidence.sourceReferences,
            selectors: props.input.sources,
          }),
        )
      return undefined
    },
  }).result
}
