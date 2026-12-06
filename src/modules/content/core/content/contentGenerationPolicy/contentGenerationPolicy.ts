import { z } from 'zod'
import {
  generationInput,
  type GenerationInput,
} from '../../../../../schemas/contentGeneration.schema'
import { writingVersion } from '../../../../../schemas/writing.schema'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import {
  generateContentDraft,
  previewContentGeneration,
} from '../generateContentDraft/generateContentDraft'
import { contentError } from '../contentRepository/utils/contentFiles'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

const policyInput = generationInput.pick({ writing: true, modelId: true }).extend({
  writing: generationInput.shape.writing.extend({
    format: z.literal('release-note'),
    profileVersion: writingVersion,
    strategyVersion: writingVersion,
  }),
})
export const generationPolicySchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('manual') }),
  z.strictObject({ mode: z.literal('suggest') }),
  policyInput.extend({
    mode: z.literal('prepare'),
    authorizeModelUse: z.literal(true),
    consolidate: z.boolean().default(false),
    modelName: z.string().min(1).max(240),
    mechanism: z.enum(['api', 'authenticated-cli']),
    provider: z.string().min(1).max(240),
    account: z.enum(['machine', 'project']).optional(),
  }),
])
type Policy = z.output<typeof generationPolicySchema>

export function contentGenerationPolicy(props: {
  project: ActivityProject
  policy?: Policy
}) {
  if (readBoundFeature().featureId)
    contentError({
      message: 'Only an installation-level session may manage generation policies.',
    })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const config = props.policy ? JSON.stringify(props.policy) : undefined
  if (config) {
    database
      .prepare(`
    INSERT INTO content_generation_policies VALUES (?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET config = excluded.config, approved_at = excluded.approved_at
  `)
      .run(props.project.projectId, config, Date.now())
    database
      .prepare(`
      INSERT OR IGNORE INTO content_opportunity_queue
        SELECT project_id, context_key FROM content_opportunities WHERE project_id = ? AND feature_id IS NOT NULL
    `)
      .run(props.project.projectId)
  }
  const row = database
    .prepare(
      'SELECT config, approved_at FROM content_generation_policies WHERE project_id = ?',
    )
    .get(props.project.projectId)
  return {
    policy: row
      ? generationPolicySchema.parse(JSON.parse(String(row.config)))
      : { mode: 'suggest' as const },
    approvedAt: row ? Number(row.approved_at) : undefined,
  }
}

export async function processAutomaticChangelog(props: { project: ActivityProject }) {
  if (readBoundFeature().featureId) return { processed: false }
  const configuration = contentGenerationPolicy(props)
  if (configuration.policy.mode !== 'prepare' || !configuration.approvedAt)
    return { processed: false }
  const policy = configuration.policy
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const id = props.project.projectId
  const now = Date.now()
  const candidates = runTransaction({
    database,
    run: () => {
      const rows = database
        .prepare(`
        SELECT DISTINCT event.oid, event.source_ref, event.feature_id
        FROM activity_git_feature_evidence event
        LEFT JOIN content_changelog_jobs job ON job.project_id = event.project_id AND job.fingerprint = event.oid
        WHERE event.project_id = ? AND event.kind = 'merged' AND event.oid IS NOT NULL
          AND event.occurred_at >= ? AND event.occurred_at <= ?
          AND json_extract(event.evidence_json, '$.approvalRef') IS NOT NULL
          AND (job.completed IS NULL OR (job.completed = 0 AND job.retry_after <= ? AND job.attempts < 3))
          AND NOT EXISTS (SELECT 1 FROM activity_git_commits commit_row
            WHERE commit_row.project_id = event.project_id AND commit_row.oid = event.oid
              AND commit_row.classification = 'content')
        ORDER BY event.occurred_at, event.oid LIMIT ?
      `)
        .all(
          id,
          new Date(configuration.approvedAt ?? now).toISOString(),
          new Date(now - (policy.consolidate ? 5 * 60_000 : 0)).toISOString(),
          now,
          policy.consolidate ? 6 : 1,
        )
      const claim = database.prepare(`
        INSERT INTO content_changelog_jobs (project_id, fingerprint, revision, review, attempts, retry_after)
        VALUES (?, ?, ?, ?, 1, ?)
        ON CONFLICT(project_id, fingerprint) DO UPDATE SET attempts = attempts + 1, retry_after = excluded.retry_after
        WHERE completed = 0 AND retry_after <= ? AND attempts < 3
      `)
      return rows.flatMap((row) => {
        const review = String(row.source_ref).split('#')[1]
        if (
          !review ||
          !claim.run(id, row.oid, row.oid, review, now + 20 * 60_000, now).changes
        )
          return []
        return [{ review, featureId: String(row.feature_id), revision: String(row.oid) }]
      })
    },
  }).result
  if (!candidates.length) return { processed: false }
  const input: GenerationInput = {
    category: 'changelog',
    modelId: policy.modelId,
    writing: policy.writing,
    sources: {
      mergeReviews: candidates.map((item) => item.review),
      featureIds: [...new Set(candidates.map((item) => item.featureId))],
      contextIds: [],
      opportunityIds: [],
      recordIds: [],
      revisions: candidates.map((item) => item.revision),
    },
    instructions:
      'Write a customer-facing changelog draft for the selected approved merges.',
  }
  try {
    const { preview } = await previewContentGeneration({
      project: props.project,
      input,
      omitExamples: true,
    })
    if (
      preview.model.name !== policy.modelName ||
      preview.model.mechanism !== policy.mechanism ||
      preview.model.provider !== policy.provider ||
      preview.model.account !== policy.account
    )
      contentError({
        message: 'The configured model changed. Reapprove automatic generation settings.',
      })
    if (
      !candidates.some((item) =>
        preview.evidence.facts.some((fact) => fact.id === 'git:' + item.revision),
      )
    ) {
      database
        .prepare(
          'UPDATE content_changelog_jobs SET completed = 1 WHERE project_id = ? AND fingerprint IN (SELECT value FROM json_each(?))',
        )
        .run(id, JSON.stringify(candidates.map((item) => item.revision)))
      return { processed: false }
    }
    await generateContentDraft({
      project: props.project,
      input,
      omitExamples: true,
      authorizedKey: preview.authorizationKey,
      authorizeModelUse: true,
      beforeExecute: () => {
        const current = contentGenerationPolicy(props)
        if (
          current.approvedAt !== configuration.approvedAt ||
          current.policy.mode !== 'prepare'
        )
          contentError({ message: 'Automatic generation authorization changed.' })
      },
    })
    database
      .prepare(
        'UPDATE content_changelog_jobs SET completed = 1 WHERE project_id = ? AND fingerprint IN (SELECT value FROM json_each(?))',
      )
      .run(id, JSON.stringify(candidates.map((item) => item.revision)))
    return { processed: true }
  } catch {
    return { processed: false }
  }
}
