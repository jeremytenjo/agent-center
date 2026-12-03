import type { DatabaseSync } from 'node:sqlite'
import {
  knowledgeClaimSchema,
  knowledgeSourceSchema,
  type KnowledgeRecord,
} from '../../../schemas/knowledge.schema'
import { activityKey } from '../../activity/projectActivity/projectActivity'
import { redactActivityText } from '../../activity/conversationContext/conversationContext'

export function writeKnowledgeRecord(
  props: Pick<
    KnowledgeRecord,
    | 'id'
    | 'projectId'
    | 'contextId'
    | 'type'
    | 'title'
    | 'description'
    | 'confidence'
    | 'provenance'
    | 'status'
    | 'supersededBy'
    | 'sources'
    | 'processing'
  > & {
    database: DatabaseSync
    replaceSources?: boolean
    privateInputs?: { conversationId: string; featureScope: string }[]
  },
) {
  const claim = knowledgeClaimSchema.parse({
    type: props.type,
    title: redactActivityText({ text: props.title }).text.slice(0, 160),
    description: redactActivityText({ text: props.description }).text.slice(0, 1200),
  })
  const now = new Date().toISOString()
  const result = props.database
    .prepare(`
    INSERT INTO knowledge_records
      (project_id, context_id, id, type, title, description, confidence, provenance, status,
        superseded_by, processing_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id, context_id, id) DO UPDATE SET title = excluded.title,
      description = excluded.description, confidence = excluded.confidence, provenance = excluded.provenance,
      status = excluded.status, superseded_by = excluded.superseded_by, updated_at = excluded.updated_at,
      processing_json = excluded.processing_json, revision = knowledge_records.revision + 1
    WHERE knowledge_records.title IS NOT excluded.title OR knowledge_records.description IS NOT excluded.description
      OR knowledge_records.confidence IS NOT excluded.confidence OR knowledge_records.provenance IS NOT excluded.provenance
      OR knowledge_records.status IS NOT excluded.status OR knowledge_records.superseded_by IS NOT excluded.superseded_by
      OR knowledge_records.processing_json IS NOT excluded.processing_json
  `)
    .run(
      props.projectId,
      props.contextId,
      props.id,
      claim.type,
      claim.title,
      claim.description,
      props.confidence,
      props.provenance,
      props.status,
      props.supersededBy ?? null,
      JSON.stringify(props.processing),
      now,
      now,
    )
  const row = props.database
    .prepare(
      'SELECT row_key FROM knowledge_records WHERE project_id = ? AND context_id = ? AND id = ?',
    )
    .get(props.projectId, props.contextId, props.id)
  const recordKey = Number(row?.row_key)
  const upsert = props.database.prepare(`
    INSERT INTO knowledge_sources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(record_key, source_key) DO UPDATE SET completeness = excluded.completeness, source_json = excluded.source_json
    WHERE knowledge_sources.source_json IS NOT excluded.source_json
  `)
  const sourceKeys: string[] = []
  let sourceChanges = 0
  props.sources.forEach((input) => {
    const source = knowledgeSourceSchema.parse(input)
    const key = activityKey({
      parts: [
        source.kind,
        source.reference,
        source.conversationFeatureId ?? '',
        source.conversationId ?? '',
      ],
    })
    sourceKeys.push(key)
    sourceChanges += Number(
      upsert.run(
        recordKey,
        key,
        source.kind,
        source.reference,
        source.conversationId ?? null,
        source.conversationFeatureId ?? (source.conversationId ? '' : null),
        source.revision ?? null,
        source.completeness,
        JSON.stringify(source),
      ).changes,
    )
  })
  if (props.replaceSources)
    sourceChanges += Number(
      props.database
        .prepare(`
    DELETE FROM knowledge_sources WHERE record_key = ? AND source_key NOT IN (SELECT value FROM json_each(?))
  `)
        .run(recordKey, JSON.stringify(sourceKeys)).changes,
    )
  const depend = props.database.prepare(
    'INSERT OR IGNORE INTO knowledge_private_inputs VALUES (?, ?, ?)',
  )
  let dependencyChanges = 0
  props.privateInputs?.forEach((input) => {
    dependencyChanges += Number(
      depend.run(recordKey, input.conversationId, input.featureScope).changes,
    )
  })
  if (sourceChanges || dependencyChanges)
    props.database
      .prepare(`
      UPDATE knowledge_records SET updated_at = ?, revision = revision + 1, occurred_at = (
        SELECT MAX(occurred_at_iso) FROM (
          SELECT strftime('%Y-%m-%dT%H:%M:%fZ', json_extract(source_json, '$.occurredAt')) AS occurred_at_iso
          FROM knowledge_sources WHERE record_key = ?
        )
      ) WHERE row_key = ?
    `)
      .run(now, recordKey, recordKey)
  return { changed: Number(Boolean(result.changes || sourceChanges)), recordKey }
}
