import { createHash, randomUUID } from 'node:crypto'
import type { SQLOutputValue } from 'node:sqlite'
import type {
  WritingExampleInput,
  WritingExampleMetadata,
} from '../../../../../schemas/writing.schema'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import {
  assertUnusedWritingId,
  recordExampleDeletion,
  recordProfileVersion,
  type Profile,
  type WritingStore,
} from '../writingProfiles/writingProfiles'

const accessible = `NOT EXISTS (
  SELECT 1 FROM writing_example_revisions acl
  WHERE acl.example_id = r.example_id AND (acl.from_version = r.from_version OR acl.until_version IS NULL)
    AND json_type(acl.metadata, '$.allowedProjectIds') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM json_each(acl.metadata, '$.allowedProjectIds') WHERE value = ?)
)`
export const examplesAtVersion = `r.profile_id = ? AND r.from_version <= ?
  AND (r.until_version IS NULL OR r.until_version > ?) AND ${accessible}`
export const exampleMetadataColumns =
  'r.example_id, r.from_version, r.updated_at, e.created_at, r.metadata'
export type ExampleMetadata = WritingExampleMetadata & {
  id: string
  revision: number
  createdAt: string
  updatedAt: string
}

export function decodeExample(props: { row: Record<string, SQLOutputValue> }): {
  example: ExampleMetadata
} {
  return {
    example: {
      ...(JSON.parse(String(props.row.metadata)) as WritingExampleMetadata),
      id: String(props.row.example_id),
      revision: Number(props.row.from_version),
      createdAt: String(props.row.created_at),
      updatedAt: String(props.row.updated_at),
    },
  }
}

export function listExamples(props: {
  store: WritingStore
  profileId: string
  version: number
  limit: number
  offset: number
}) {
  const rows = props.store.database
    .prepare(`
    SELECT ${exampleMetadataColumns} FROM writing_example_revisions r
    JOIN writing_examples e ON e.id = r.example_id
    WHERE ${examplesAtVersion}
    ORDER BY r.updated_at DESC, r.example_id LIMIT ? OFFSET ?
  `)
    .all(
      props.profileId,
      props.version,
      props.version,
      props.store.project.projectId,
      props.limit,
      props.offset,
    )
  return { examples: rows.map((row) => decodeExample({ row }).example) }
}

export function readExample(props: {
  store: WritingStore
  profileId: string
  version: number
  id: string
}) {
  const row = props.store.database
    .prepare(`
    SELECT ${exampleMetadataColumns}, t.body,
      (SELECT json_extract(current.metadata, '$.allowedProjectIds') FROM writing_example_revisions current
       WHERE current.example_id = r.example_id AND current.until_version IS NULL) AS current_access
    FROM writing_example_revisions r
    JOIN writing_examples e ON e.id = r.example_id
    JOIN writing_example_text t ON t.example_id = r.example_id AND t.digest = r.text_digest
    WHERE r.example_id = ? AND ${examplesAtVersion}
  `)
    .get(
      props.id,
      props.profileId,
      props.version,
      props.version,
      props.store.project.projectId,
    )
  if (!row)
    contentError({
      message: 'Writing example is unavailable for this profile version and project.',
      code: ERROR_CODES.selectionNotFound,
    })
  const { example } = decodeExample({ row })
  const current =
    typeof row.current_access === 'string'
      ? (JSON.parse(row.current_access) as string[])
      : undefined
  const effectiveProjectIds =
    example.allowedProjectIds && current
      ? example.allowedProjectIds.filter((id) => current.includes(id))
      : (example.allowedProjectIds ?? current)
  return { example: { ...example, text: String(row.body) }, effectiveProjectIds }
}

export function saveExample(props: {
  store: WritingStore
  profile: Profile
  input: WritingExampleInput
  id?: string
  imported?: { id: string; createdAt: string; updatedAt: string }
  version?: number
}) {
  if (props.profile.projectId !== null && props.input.allowedProjectIds !== undefined)
    contentError({
      message: 'Project brand examples already inherit their project scope.',
    })
  const id = props.id ?? props.imported?.id ?? randomUUID()
  const { text, ...fields } = props.input
  const metadata = JSON.stringify(fields)
  const digest = createHash('sha256').update(text).digest('hex')
  const now = props.imported?.updatedAt ?? new Date().toISOString()
  const database = props.store.database
  if (props.id) {
    readExample({
      store: props.store,
      profileId: props.profile.id,
      version: props.profile.activeVersion,
      id,
    })
    const current = database
      .prepare(`
      SELECT metadata, text_digest FROM writing_example_revisions WHERE example_id = ? AND until_version IS NULL
    `)
      .get(id)
    if (current?.metadata === metadata && current.text_digest === digest)
      return { exampleId: id, version: props.profile.activeVersion }
  } else {
    assertUnusedWritingId({ store: props.store, kind: 'example', id })
    database
      .prepare(
        'INSERT INTO writing_examples(id, profile_id, created_at) VALUES (?, ?, ?)',
      )
      .run(id, props.profile.id, props.imported?.createdAt ?? now)
  }
  const version =
    props.version ??
    recordProfileVersion({ store: props.store, profile: props.profile, force: true })
      .version
  database
    .prepare(
      'UPDATE writing_example_revisions SET until_version = ? WHERE example_id = ? AND until_version IS NULL',
    )
    .run(version, id)
  database
    .prepare(
      'INSERT OR IGNORE INTO writing_example_text(example_id, digest, body) VALUES (?, ?, ?)',
    )
    .run(id, digest, text)
  database
    .prepare(`
    INSERT INTO writing_example_revisions(profile_id, example_id, from_version, updated_at, format, platform, metadata, text_digest)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .run(
      props.profile.id,
      id,
      version,
      now,
      props.input.format,
      props.input.platform ?? null,
      metadata,
      digest,
    )
  const insertFacet = database.prepare(
    'INSERT OR IGNORE INTO writing_example_facets VALUES (?, ?, ?, ?, ?)',
  )
  props.input.likes.forEach((quality) =>
    insertFacet.run(props.profile.id, 'quality', quality.toLowerCase(), id, version),
  )
  props.input.audience.forEach((audience) =>
    insertFacet.run(props.profile.id, 'audience', audience.toLowerCase(), id, version),
  )
  return { exampleId: id, version }
}

export function deleteExample(props: {
  store: WritingStore
  profile: Profile
  id: string
}) {
  const row = props.store.database
    .prepare('SELECT 1 FROM writing_examples WHERE id = ? AND profile_id = ?')
    .get(props.id, props.profile.id)
  if (!row)
    contentError({
      message: 'Writing example is unavailable in this project.',
      code: ERROR_CODES.selectionNotFound,
    })
  props.store.database
    .prepare("INSERT INTO writing_deleted_ids(kind, id) VALUES ('example', ?)")
    .run(props.id)
  props.store.database.prepare('DELETE FROM writing_examples WHERE id = ?').run(props.id)
  const { version } = recordExampleDeletion({
    store: props.store,
    profile: props.profile,
  })
  return { deleted: props.id, version }
}
