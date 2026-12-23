import { z } from 'zod'
import { contentIdSchema } from '../../../../../schemas/content.schema'
import { generationDigest } from '../../../../../schemas/contentGeneration.schema'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { checkWritingCredentials } from '../../writing/checkWritingCredentials/checkWritingCredentials'
import { contentEditFieldsSchema } from '../contentRepository/contentMutationSchemas/contentMutationSchemas'
import { loadContent } from '../contentIndex/contentIndex'
import { contentError } from '../contentRepository/utils/contentFiles'

const recoveryInput = z.strictObject({
  token: generationDigest,
  body: z
    .string()
    .max(512 * 1024)
    .optional(),
  fields: contentEditFieldsSchema,
  listDrafts: z.partialRecord(
    z.enum([
      'tags',
      'audience',
      'destinations',
      'contexts',
      'features',
      'relatedPosts',
      'revisions',
      'knowledgeRecords',
    ]),
    z.string(),
  ),
})
const entryId = { id: contentIdSchema }
export const recoveryRequest = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('recovery.load'), ...entryId }),
  z.strictObject({
    operation: z.literal('recovery.save'),
    ...entryId,
    draft: recoveryInput,
  }),
  z.strictObject({
    operation: z.literal('recovery.discard'),
    ...entryId,
    version: z.number().int().positive(),
  }),
])
export type RecoveryDraft = z.input<typeof recoveryInput>

/** Drafts saved before changelog removal may carry release edits; drop them. */
const withoutReleaseDrafts = (value: unknown): unknown => {
  if (!value || typeof value !== 'object') return value
  const {
    releaseDrafts: _releaseDrafts,
    fields,
    ...rest
  } = value as Record<string, unknown>
  if (!fields || typeof fields !== 'object') return { ...rest, fields }
  const { release: _release, ...kept } = fields as Record<string, unknown>
  return { ...rest, fields: kept }
}

export async function contentDraftRecovery(props: {
  project: ActivityProject
  request: z.output<typeof recoveryRequest>
}) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const key = [
    props.project.projectId,
    props.project.repositoryRoot,
    props.request.id,
  ] as const
  const cutoff = Date.now() - 14 * 86400_000
  if (props.request.operation === 'recovery.discard') {
    database
      .prepare(`
      DELETE FROM content_draft_recovery WHERE project_id = ? AND checkout = ? AND content_id = ?
      AND updated_at = ?
    `)
      .run(...key, props.request.version)
    return { discarded: true }
  }
  if (props.request.operation === 'recovery.load') {
    const row = database
      .prepare(`
      SELECT token, data, updated_at FROM content_draft_recovery
      WHERE project_id = ? AND checkout = ? AND content_id = ? AND updated_at >= ?
    `)
      .get(...key, cutoff)
    if (!row) return { recovered: undefined }
    const current = await loadContent({
      project: props.project,
      id: props.request.id,
    }).catch(() => undefined)
    return {
      recovered: {
        draft: recoveryInput.parse(withoutReleaseDrafts(JSON.parse(String(row.data)))),
        version: Number(row.updated_at),
        conflict: current?.entry.token !== row.token,
      },
    }
  }
  checkWritingCredentials({ value: props.request.draft })
  const json = JSON.stringify(props.request.draft)
  if (Buffer.byteLength(json) > 768 * 1024)
    contentError({
      message:
        'This draft is too large for private recovery. Save it as repository content.',
    })
  const now = Date.now()
  const request = props.request
  return runTransaction({
    database,
    run: () => {
      database
        .prepare('DELETE FROM content_draft_recovery WHERE updated_at < ?')
        .run(cutoff)
      const row = database
        .prepare(`
        INSERT INTO content_draft_recovery VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id, checkout, content_id) DO UPDATE SET
          token = excluded.token, data = excluded.data, updated_at = max(updated_at + 1, excluded.updated_at)
        RETURNING updated_at
      `)
        .get(...key, request.draft.token, json, now)
      database
        .prepare(`
        DELETE FROM content_draft_recovery WHERE rowid IN (
          SELECT rowid FROM content_draft_recovery WHERE project_id = ?
          ORDER BY updated_at DESC, rowid DESC LIMIT -1 OFFSET 24
        )
      `)
        .run(props.project.projectId)
      return { version: Number(row?.updated_at) }
    },
  }).result
}
