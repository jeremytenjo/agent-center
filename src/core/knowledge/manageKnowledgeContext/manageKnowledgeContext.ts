import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { featureIdSchema } from '../../../schemas/ids'
import {
  developmentKnowledgeContextSchema,
  knowledgeContextId,
} from '../../../schemas/knowledge.schema'
import {
  enforceFeatureScope,
  loadFeatureBundle,
} from '../../features/loadFeatureBundle/loadFeatureBundle'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../database/runTransaction/runTransaction'
import type { ActivityProject } from '../../activity/projectActivity/projectActivity'
import {
  readConversationCompleteness,
  redactActivityText,
} from '../../activity/conversationContext/conversationContext'
import { gitObjectId } from '../../activity/gitActivity/contract'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'

export function getKnowledgeContext(props: {
  project: ActivityProject
  contextId: string
}) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const row = database
    .prepare('SELECT * FROM knowledge_contexts WHERE project_id = ? AND id = ?')
    .get(props.project.projectId, knowledgeContextId.parse(props.contextId))
  if (!row) throw new Error('Development context was not found in this project.')
  const featureId = row.feature_id === null ? undefined : String(row.feature_id)
  const { featureId: boundFeatureId } = readBoundFeature()
  if (boundFeatureId && props.contextId !== 'feature:' + boundFeatureId)
    throw new Error(
      'This agent can access only its feature’s primary development context.',
    )
  return {
    context: developmentKnowledgeContextSchema.parse({
      id: String(row.id),
      projectId: props.project.projectId,
      title: String(row.title),
      featureId,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }),
  }
}

export async function createKnowledgeContext(props: {
  project: ActivityProject
  title?: string
  featureId?: string
}) {
  if (props.featureId) enforceFeatureScope({ featureId: props.featureId })
  else if (readBoundFeature().featureId)
    throw new Error('Standalone contexts are outside this agent’s feature scope.')
  const feature = props.featureId
    ? await loadFeatureBundle({
        root: props.project.repositoryRoot,
        featureId: props.featureId,
      })
    : undefined
  const id = feature ? 'feature:' + feature.feature.id : randomUUID()
  const rawTitle = z
    .string()
    .trim()
    .min(1)
    .max(160)
    .parse(props.title ?? feature?.feature.title.slice(0, 160))
  const title = redactActivityText({ text: rawTitle }).text.slice(0, 160)
  const now = new Date().toISOString()
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  runTransaction({
    database,
    run: () => {
      const { changes } = database
        .prepare('INSERT OR IGNORE INTO knowledge_contexts VALUES (?, ?, ?, ?, ?, ?)')
        .run(props.project.projectId, id, title, props.featureId ?? null, now, now)
      if (changes)
        database
          .prepare(
            'INSERT INTO knowledge_context_history(project_id, context_id, feature_id, occurred_at) VALUES (?, ?, ?, ?)',
          )
          .run(props.project.projectId, id, props.featureId ?? null, now)
    },
  })
  return getKnowledgeContext({ project: props.project, contextId: id })
}

export async function associateKnowledgeFeature(props: {
  project: ActivityProject
  contextId: string
  featureId: string | null
}) {
  getKnowledgeContext(props)
  if (props.contextId.startsWith('feature:'))
    throw new Error('The primary feature context has fixed ownership.')
  if (props.featureId !== null) {
    await loadFeatureBundle({
      root: props.project.repositoryRoot,
      featureId: featureIdSchema.parse(props.featureId),
    })
  }
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const now = new Date().toISOString()
  runTransaction({
    database,
    run: () => {
      const { changes } = database
        .prepare(`
      UPDATE knowledge_contexts SET feature_id = ?, updated_at = ? WHERE project_id = ?
        AND id = ? AND feature_id IS NOT ?
    `)
        .run(
          props.featureId,
          now,
          props.project.projectId,
          props.contextId,
          props.featureId,
        )
      if (changes) {
        database
          .prepare(`
          DELETE FROM knowledge_checkpoints WHERE project_id = ? AND context_id = ?
            AND source = 'knowledge:feature-projection'
        `)
          .run(props.project.projectId, props.contextId)
        database
          .prepare(`
        DELETE FROM knowledge_records WHERE project_id = ? AND context_id = ? AND (
          json_extract(processing_json, '$.operation') = 'consolidation' OR
          (json_extract(processing_json, '$.operation') = 'projection'
            AND EXISTS (SELECT 1 FROM knowledge_sources WHERE record_key = row_key AND kind <> 'git'))
        )
      `)
          .run(props.project.projectId, props.contextId)
        database
          .prepare(
            'INSERT INTO knowledge_context_history(project_id, context_id, feature_id, occurred_at) VALUES (?, ?, ?, ?)',
          )
          .run(props.project.projectId, props.contextId, props.featureId, now)
        database
          .prepare(`
        UPDATE knowledge_jobs SET status = 'pending', lease = NULL, lease_until = 0, fingerprint = NULL
        WHERE project_id = ? AND context_id = ?
      `)
          .run(props.project.projectId, props.contextId)
      }
    },
  })
  return getKnowledgeContext(props)
}

export function linkKnowledgeConversation(props: {
  project: ActivityProject
  contextId: string
  conversationId: string
  featureId?: string
}) {
  const { context } = getKnowledgeContext(props)
  if (context.id.startsWith('feature:') && context.featureId !== props.featureId)
    throw new Error(
      'Use a separate development context to associate conversations across feature scopes.',
    )
  const bound = readBoundFeature().featureId
  if (bound && bound !== props.featureId)
    throw new Error('Conversation is outside this agent’s feature scope.')
  z.string().min(1).max(512).parse(props.conversationId)
  if (props.featureId) featureIdSchema.parse(props.featureId)
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  return runTransaction({
    database,
    run: () => {
      const { completeness } = readConversationCompleteness({
        project: props.project,
        conversationId: props.conversationId,
        featureId: props.featureId,
      })
      const known = database
        .prepare(`
      SELECT 1 FROM activity_coverage WHERE project_id = ? AND feature_scope = ? AND conversation_id = ?
    `)
        .get(props.project.projectId, props.featureId ?? '', props.conversationId)
      if (completeness.deleted || (!known && !completeness.messageCount))
        throw new Error('Conversation is unavailable in this project and scope.')
      const result = database
        .prepare('INSERT OR IGNORE INTO knowledge_conversations VALUES (?, ?, ?, ?)')
        .run(
          props.project.projectId,
          props.contextId,
          props.conversationId,
          props.featureId ?? '',
        )
      return { linked: Boolean(result.changes) }
    },
  }).result
}

export function linkKnowledgeRevision(props: {
  project: ActivityProject
  contextId: string
  revision: string
  repositoryId?: string
}) {
  getKnowledgeContext(props)
  if (readBoundFeature().featureId)
    throw new Error('Explicit project Git associations require project access.')
  if (!gitObjectId.test(props.revision)) throw new Error('Expected a full Git revision.')
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const matches = database
    .prepare(`
    SELECT repository_id FROM activity_git_commits WHERE project_id = ? AND oid = ?
      AND (? IS NULL OR repository_id = ?) LIMIT 2
  `)
    .all(
      props.project.projectId,
      props.revision,
      props.repositoryId ?? null,
      props.repositoryId ?? null,
    )
  if (matches.length !== 1)
    throw new Error(
      'Git revision is unavailable or ambiguous. Reconcile Git activity or specify its repository ID.',
    )
  const result = database
    .prepare('INSERT OR IGNORE INTO knowledge_revisions VALUES (?, ?, ?, ?)')
    .run(
      props.project.projectId,
      props.contextId,
      String(matches[0]?.repository_id),
      props.revision,
    )
  return { linked: Boolean(result.changes) }
}
