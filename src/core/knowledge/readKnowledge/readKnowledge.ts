import { z } from 'zod'
import type { SQLInputValue } from 'node:sqlite'
import {
  knowledgeCompletenessSchema,
  knowledgeConfidenceSchema,
  knowledgeRecordSchema,
  knowledgeContextId,
  knowledgeSourceSchema,
  knowledgeTypeSchema,
  type KnowledgeCompleteness,
} from '../../../schemas/knowledge.schema'
import {
  readConversationCompleteness,
  type ConversationCompleteness,
} from '../../activity/conversationContext/conversationContext'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import type { ActivityProject } from '../../activity/projectActivity/projectActivity'
import { enforceFeatureScope } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { gitObjectId } from '../../activity/gitActivity/contract'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'

export function knowledgeCompleteness(props: { coverage: ConversationCompleteness }): {
  completeness: KnowledgeCompleteness
} {
  return {
    completeness:
      props.coverage.sourceStatus === 'missing'
        ? 'missing'
        : props.coverage.sourceStatus === 'truncated'
          ? 'truncated'
          : props.coverage.status,
  }
}

const querySchema = z.object({
  contextId: knowledgeContextId.optional(),
  recordIds: z
    .array(z.string().regex(/^[0-9a-f]{64}$/))
    .min(1)
    .max(100)
    .optional(),
  featureId: z.string().max(200).optional(),
  conversationId: z.string().max(512).optional(),
  revision: z.string().regex(gitObjectId).optional(),
  source: z.string().max(1200).optional(),
  type: knowledgeTypeSchema.optional(),
  confidence: knowledgeConfidenceSchema.optional(),
  completeness: knowledgeCompletenessSchema.optional(),
  provenance: knowledgeRecordSchema.shape.provenance.optional(),
  since: z.iso.datetime({ offset: true }).optional(),
  until: z.iso.datetime({ offset: true }).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  limit: z.number().int().min(1).max(100).default(30),
})
export type KnowledgeQuery = z.input<typeof querySchema>

export function readKnowledge(props: {
  project: ActivityProject
  query: KnowledgeQuery
}) {
  const query = querySchema.parse(props.query)
  const bound = readBoundFeature().featureId
  if (bound && query.featureId) enforceFeatureScope({ featureId: query.featureId })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const values: SQLInputValue[] = [props.project.projectId]
  const terms = ['r.project_id = ?']
  const filters: [string, string | undefined][] = [
    [
      'r.id IN (SELECT value FROM json_each(?))',
      query.recordIds && JSON.stringify(query.recordIds),
    ],
    ['c.feature_id = ?', bound ?? query.featureId],
    ['r.context_id = ?', bound ? 'feature:' + bound : query.contextId],
    ['r.type = ?', query.type],
    ['r.confidence = ?', query.confidence],
    ['r.provenance = ?', query.provenance],
    [
      'COALESCE(r.occurred_at,r.created_at) >= ?',
      query.since && new Date(query.since).toISOString(),
    ],
    [
      'COALESCE(r.occurred_at,r.created_at) < ?',
      query.until && new Date(query.until).toISOString(),
    ],
    [
      'EXISTS (SELECT 1 FROM knowledge_sources WHERE record_key = r.row_key AND conversation_id = ?)',
      query.conversationId,
    ],
    [
      'EXISTS (SELECT 1 FROM knowledge_sources WHERE record_key = r.row_key AND revision = ?)',
      query.revision,
    ],
    [
      'EXISTS (SELECT 1 FROM knowledge_sources WHERE record_key = r.row_key AND reference = ?)',
      query.source,
    ],
    [
      'EXISTS (SELECT 1 FROM knowledge_sources WHERE record_key = r.row_key AND completeness = ?)',
      query.completeness,
    ],
    [
      'r.row_key IN (SELECT rowid FROM knowledge_fts WHERE knowledge_fts MATCH ?)',
      query.search && '"' + query.search.replaceAll('"', '""') + '"',
    ],
  ]
  filters.forEach(([term, value]) => {
    if (value !== undefined) {
      terms.push(term)
      values.push(value)
    }
  })
  const rows = database
    .prepare(`
    SELECT r.*, c.feature_id FROM knowledge_records r
    JOIN knowledge_contexts c ON (c.project_id,c.id) = (r.project_id,r.context_id)
    WHERE ${terms.join(' AND ')}
    ORDER BY COALESCE(r.occurred_at,r.created_at) DESC, r.id, r.context_id LIMIT ?
  `)
    .all(...values, query.limit + 1)
  const sourceQuery = database.prepare(
    'SELECT source_json FROM knowledge_sources WHERE record_key = ? ORDER BY source_key LIMIT 33',
  )
  const coverage = new Map<string, KnowledgeCompleteness>()
  const records = rows.slice(0, query.limit).map((row) => {
    const refs = sourceQuery.all(row.row_key ?? null)
    const sources = refs.slice(0, 32).map((ref) => {
      const source = knowledgeSourceSchema.parse(JSON.parse(String(ref.source_json)))
      if (!source.conversationId || source.kind !== 'message') return source
      const key = JSON.stringify([source.conversationFeatureId, source.conversationId])
      let completeness = coverage.get(key)
      if (!completeness) {
        completeness = knowledgeCompleteness({
          coverage: readConversationCompleteness({
            project: props.project,
            featureId: source.conversationFeatureId,
            conversationId: source.conversationId,
          }).completeness,
        }).completeness
        coverage.set(key, completeness)
      }
      return { ...source, currentCompleteness: completeness }
    })
    return {
      ...knowledgeRecordSchema.parse({
        id: row.id,
        projectId: row.project_id,
        contextId: row.context_id,
        featureId: row.feature_id ?? undefined,
        type: row.type,
        title: row.title,
        description: row.description,
        confidence: row.confidence,
        provenance: row.provenance,
        status: row.status,
        supersededBy: row.superseded_by ?? undefined,
        occurredAt: row.occurred_at ?? undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        processing: JSON.parse(String(row.processing_json)),
        sources,
      }),
      sourcesTruncated: refs.length > 32,
    }
  })
  return { records, truncated: rows.length > query.limit }
}
