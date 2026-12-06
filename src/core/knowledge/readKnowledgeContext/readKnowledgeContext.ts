import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { readConversationCompleteness } from '../../activity/conversationContext/conversationContext'
import { visibleGitSession } from '../../activity/gitActivity/gitCorrelation/gitCorrelation'
import type { ActivityProject } from '../../activity/projectActivity/projectActivity'
import { getKnowledgeContext } from '../manageKnowledgeContext/manageKnowledgeContext'
import { readKnowledge } from '../readKnowledge/readKnowledge'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'

export function listKnowledgeContexts(props: {
  project: ActivityProject
  featureId?: string
  conversationId?: string
}) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const bound = readBoundFeature().featureId
  const rows = database
    .prepare(`
    SELECT id, title, feature_id, created_at, updated_at FROM knowledge_contexts
    WHERE project_id = ? AND (? IS NULL OR id = ?) AND (? IS NULL OR feature_id = ?)
    AND (? IS NULL OR EXISTS (
      SELECT 1 FROM knowledge_conversations c WHERE c.project_id = knowledge_contexts.project_id
        AND c.context_id = knowledge_contexts.id AND c.conversation_id = ?
    ))
    ORDER BY updated_at DESC, id LIMIT 101
  `)
    .all(
      props.project.projectId,
      bound ?? null,
      bound ? 'feature:' + bound : null,
      props.featureId ?? null,
      props.featureId ?? null,
      props.conversationId ?? null,
      props.conversationId ?? null,
    )
  return {
    contexts: rows.slice(0, 100).map((row) => ({
      id: row.id,
      title: row.title,
      featureId: row.feature_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    truncated: rows.length > 100,
  }
}

export function readKnowledgeContext(props: {
  project: ActivityProject
  contextId: string
}) {
  const { context } = getKnowledgeContext(props)
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const key = [props.project.projectId, context.id] as const
  const history = database
    .prepare(`
    SELECT feature_id AS featureId, occurred_at AS occurredAt FROM knowledge_context_history
    WHERE project_id = ? AND context_id = ? ORDER BY sequence DESC LIMIT 101
  `)
    .all(...key)
  const conversations = database
    .prepare(`
    SELECT conversation_id, feature_scope FROM knowledge_conversations
    WHERE project_id = ? AND context_id = ? ORDER BY conversation_id, feature_scope LIMIT 101
  `)
    .all(...key)
  const sessions = database
    .prepare(`
    SELECT session.id, json_extract(session.identity_json, '$.agentId') AS agentId,
      json_extract(session.identity_json, '$.harness') AS harness,
      json_extract(session.identity_json, '$.client') AS client, session.started_at AS startedAt,
      conversation.conversation_id AS conversationId, conversation.feature_scope AS featureScope
    FROM knowledge_conversations AS conversation
    JOIN activity_sessions AS session ON session.project_id = conversation.project_id
      AND json_extract(session.identity_json, '$.conversationId') = conversation.conversation_id
      AND COALESCE(json_extract(session.identity_json, '$.featureId'), '') = conversation.feature_scope
    WHERE conversation.project_id = ? AND conversation.context_id = ? AND ${visibleGitSession}
    ORDER BY session.started_at DESC, session.id LIMIT 101
  `)
    .all(...key)
  const ambiguousGit = database
    .prepare(`
    SELECT link.repository_id AS repositoryId, link.oid AS revision, link.session_id AS sessionId,
      COALESCE(link.confidence, 'unresolved') AS association, link.evidence_json
    FROM knowledge_conversations AS conversation
    JOIN activity_sessions AS session ON session.project_id = conversation.project_id
      AND json_extract(session.identity_json, '$.conversationId') = conversation.conversation_id
      AND COALESCE(json_extract(session.identity_json, '$.featureId'), '') = conversation.feature_scope
    JOIN activity_git_links AS link ON link.project_id = session.project_id AND link.session_id = session.id
    WHERE conversation.project_id = ? AND conversation.context_id = ? AND ${visibleGitSession}
      AND link.decision IS NULL AND COALESCE(link.confidence, 'unresolved') IN ('suggested', 'strongly-inferred', 'unresolved')
    ORDER BY link.repository_id, link.oid, link.session_id LIMIT 101
  `)
    .all(...key)
  const gitCoverage = database
    .prepare(`
    SELECT source_key AS repositoryId,
      json_array_length(cursor, '$.frontier') AS pendingRevisions,
      json_array_length(cursor, '$.unavailable') AS unavailableRevisions,
      json_array_length(cursor, '$.shallow') AS shallowBoundaries,
      json_extract(cursor, '$.reflogGap') AS reflogGap
    FROM activity_checkpoints WHERE project_id = ? AND processor = 'git-repository-v1'
    ORDER BY source_key LIMIT 101
  `)
    .all(props.project.projectId)
  const jobs = database
    .prepare(`
    SELECT operation, status, attempts, metrics_json FROM knowledge_jobs WHERE project_id = ? AND context_id = ?
  `)
    .all(...key)
  const runs = database
    .prepare(`
    SELECT id, operation, status, started_at AS startedAt, finished_at AS finishedAt,
      instruction_version AS instructionVersion, metrics_json
    FROM knowledge_runs WHERE project_id = ? AND context_id = ?
    ORDER BY started_at DESC, id DESC LIMIT 31
  `)
    .all(...key)
  const snapshots = database
    .prepare(`
    SELECT path, feature_id AS featureId, digest, published_at AS indexedAt
    FROM knowledge_snapshots WHERE project_id = ? AND context_id = ? ORDER BY published_at DESC, path LIMIT 101
  `)
    .all(...key)
  return {
    context,
    ...readKnowledge({ project: props.project, query: { contextId: context.id } }),
    ownershipHistory: history.slice(0, 100),
    conversations: conversations.slice(0, 100).map((row) => {
      const conversationId = String(row.conversation_id)
      const featureId = row.feature_scope ? String(row.feature_scope) : undefined
      return {
        conversationId,
        featureId,
        ...readConversationCompleteness({
          project: props.project,
          conversationId,
          featureId,
        }),
      }
    }),
    sessions: sessions.slice(0, 100),
    ambiguousGit: ambiguousGit.slice(0, 100).map((row) => ({
      repositoryId: row.repositoryId,
      revision: row.revision,
      sessionId: row.sessionId,
      association: row.association,
      completeness: 'ambiguous-git',
      evidence: JSON.parse(String(row.evidence_json)),
    })),
    gitCoverage: gitCoverage.slice(0, 100),
    jobs: jobs.map((row) => ({
      operation: row.operation,
      status: row.status,
      attempts: row.attempts,
      metrics: row.metrics_json ? JSON.parse(String(row.metrics_json)) : undefined,
    })),
    snapshots: snapshots.slice(0, 100),
    modelRuns: runs.slice(0, 30).map(({ metrics_json, ...run }) => ({
      ...run,
      metrics: metrics_json ? JSON.parse(String(metrics_json)) : undefined,
    })),
    modelRunsTruncated: runs.length > 30,
    relationshipsTruncated: [
      history,
      conversations,
      sessions,
      ambiguousGit,
      snapshots,
    ].some((rows) => rows.length > 100),
  }
}
