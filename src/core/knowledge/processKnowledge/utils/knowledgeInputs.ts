import type { DatabaseSync } from 'node:sqlite'
import {
  knowledgeSourceSchema,
  type KnowledgeSource,
} from '../../../../schemas/knowledge.schema'
import {
  activityKey,
  type ActivityProject,
} from '../../../activity/projectActivity/projectActivity'
import {
  readConversationCompleteness,
  redactActivityText,
} from '../../../activity/conversationContext/conversationContext'
import { knowledgeCompleteness } from '../../readKnowledge/readKnowledge'

export type PrivateInput = { conversationId: string; featureScope: string }
export type KnowledgeInput = {
  id: string
  text: string
  sources: KnowledgeSource[]
  privateInputs: PrivateInput[]
  checkpoint?: { source: string; sourceId: string; fingerprint: string }
  record?: { rowKey: number; revision: number }
}

export function extractionInputs(props: {
  database: DatabaseSync
  project: ActivityProject
  contextId: string
  completedOnly?: boolean
}) {
  const rows = props.database
    .prepare(`
    SELECT message.source, message.source_id, message.text, message.role, message.feature_scope,
      message.conversation_id, message.occurred_at, message.session_id
    FROM knowledge_conversations AS conversation
    JOIN activity_messages AS message ON (message.project_id, message.feature_scope, message.conversation_id)
      = (conversation.project_id, conversation.feature_scope, conversation.conversation_id)
    LEFT JOIN knowledge_checkpoints AS checkpoint ON checkpoint.project_id = conversation.project_id
      AND checkpoint.context_id = conversation.context_id AND checkpoint.source = message.source
      AND checkpoint.source_id = message.source_id
    WHERE conversation.project_id = ? AND conversation.context_id = ?
      AND checkpoint.source_id IS NULL
      AND (? = 0 OR EXISTS (SELECT 1 FROM activity_events AS boundary
        WHERE boundary.project_id = message.project_id
          AND boundary.event_type IN ('turn_completed', 'session_completed')
          AND boundary.occurred_at >= message.sort_at
          AND (boundary.session_id = message.session_id OR (
            COALESCE(boundary.feature_id, '') = message.feature_scope
            AND json_extract(boundary.event_json, '$.conversationId') = message.conversation_id
          ))))
      AND NOT EXISTS (SELECT 1 FROM activity_conversation_deletions AS deleted
        WHERE deleted.project_id = message.project_id AND deleted.conversation_id = message.conversation_id
          AND (deleted.feature_scope = message.feature_scope OR deleted.conversation_id LIKE 'external:%'))
    ORDER BY message.sort_at, COALESCE(message.ordinal, -1), message.source_id, message.source LIMIT 97
  `)
    .all(props.project.projectId, props.contextId, Number(Boolean(props.completedOnly)))
  const coverageByConversation = new Map<string, KnowledgeSource['completeness']>()
  const inputs = rows.slice(0, 96).map((row): KnowledgeInput => {
    const conversationId = String(row.conversation_id)
    const featureScope = String(row.feature_scope)
    const key = JSON.stringify([featureScope, conversationId])
    let coverage = coverageByConversation.get(key)
    if (!coverage) {
      coverage = knowledgeCompleteness({
        coverage: readConversationCompleteness({
          project: props.project,
          conversationId,
          featureId: featureScope || undefined,
        }).completeness,
      }).completeness
      coverageByConversation.set(key, coverage)
    }
    const source = String(row.source)
    const sourceId = String(row.source_id)
    const id = activityKey({ parts: ['message', source, sourceId] })
    const text = redactActivityText({ text: String(row.text) }).text
    return {
      id,
      text:
        text.length > 3200
          ? text.slice(0, 2300) + '\n[Middle omitted]\n' + text.slice(-900)
          : text,
      checkpoint: { source, sourceId, fingerprint: activityKey({ parts: [id, text] }) },
      sources: [
        {
          kind: 'message',
          capture: { source, id: sourceId },
          reference: 'activity:' + id,
          conversationId,
          conversationFeatureId: featureScope || undefined,
          sessionId: row.session_id ? String(row.session_id) : undefined,
          occurredAt: String(row.occurred_at),
          role: row.role === 'user' ? 'user' : 'agent',
          completeness: text.length > 3200 ? 'truncated' : coverage,
        },
      ],
      privateInputs: [{ conversationId, featureScope }],
    }
  })
  return { inputs, more: rows.length > inputs.length }
}

export function consolidationInputs(props: {
  database: DatabaseSync
  project: ActivityProject
  contextId: string
}) {
  const rows = props.database
    .prepare(`
    SELECT row_key, id, type, title, description, provenance, status, superseded_by, revision, updated_at FROM knowledge_records
    WHERE project_id = ? AND context_id = ?
      AND json_extract(processing_json, '$.operation') <> 'consolidation'
      AND (SELECT COUNT(*) FROM knowledge_sources WHERE record_key = row_key) <= 24
    ORDER BY
      CASE WHEN type IN ('unresolved-question', 'limitation') THEN 0
        WHEN provenance IN ('approved', 'verified') OR status = 'superseded' THEN 1 ELSE 2 END,
      updated_at DESC, id LIMIT 13
  `)
    .all(props.project.projectId, props.contextId)
  const sources = props.database.prepare(
    'SELECT source_json FROM knowledge_sources WHERE record_key = ? ORDER BY source_key',
  )
  const dependencies = props.database.prepare(
    'SELECT conversation_id, feature_scope FROM knowledge_private_inputs WHERE record_key = ?',
  )
  const inputs = rows.slice(0, 12).map((row): KnowledgeInput => {
    const references = sources
      .all(row.row_key ?? null)
      .map((item) => knowledgeSourceSchema.parse(JSON.parse(String(item.source_json))))
    return {
      id: String(row.id),
      text: JSON.stringify({
        type: row.type,
        title: row.title,
        description: row.description,
        provenance: row.provenance,
        status: row.status,
        supersededBy: row.superseded_by ?? undefined,
      }),
      sources: references,
      privateInputs: [
        ...dependencies.all(row.row_key ?? null).map((item) => ({
          conversationId: String(item.conversation_id),
          featureScope: String(item.feature_scope),
        })),
        ...references.flatMap((reference) =>
          reference.conversationId
            ? [
                {
                  conversationId: reference.conversationId,
                  featureScope: reference.conversationFeatureId ?? '',
                },
              ]
            : [],
        ),
      ],
      record: { rowKey: Number(row.row_key), revision: Number(row.revision) },
    }
  })
  return { inputs, more: rows.length > inputs.length }
}
