import { visibleGitSession } from '../../activity/gitActivity/gitCorrelation/gitCorrelation'
import {
  activityKey,
  type ActivityProject,
} from '../../activity/projectActivity/projectActivity'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../database/runTransaction/runTransaction'
import { getKnowledgeContext } from '../manageKnowledgeContext/manageKnowledgeContext'
import { projectFeatureKnowledge } from '../projectFeatureKnowledge/projectFeatureKnowledge'
import { writeKnowledgeRecord } from '../writeKnowledgeRecord/writeKnowledgeRecord'

export async function refreshKnowledge(props: {
  project: ActivityProject
  contextId: string
}) {
  const { context } = getKnowledgeContext(props)
  const projected = context.featureId
    ? await projectFeatureKnowledge({
        project: props.project,
        contextId: context.id,
        featureId: context.featureId,
      })
    : { projected: 0, stale: 0 }
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  return runTransaction({
    database,
    run: () => {
      const live = getKnowledgeContext(props).context
      if (live.featureId !== context.featureId)
        throw new Error('Context ownership changed during refresh.')
      if (context.featureId && context.id === 'feature:' + context.featureId) {
        database
          .prepare(`
        INSERT OR IGNORE INTO knowledge_conversations
        SELECT coverage.project_id, ?, coverage.conversation_id, coverage.feature_scope
        FROM activity_coverage AS coverage WHERE coverage.project_id = ? AND coverage.feature_scope = ?
          AND NOT EXISTS (SELECT 1 FROM activity_conversation_deletions AS deleted
            WHERE deleted.project_id = coverage.project_id AND deleted.conversation_id = coverage.conversation_id
              AND (deleted.feature_scope = coverage.feature_scope OR deleted.conversation_id LIKE 'external:%'))
      `)
          .run(context.id, props.project.projectId, context.featureId)
      }
      const commitRows = database
        .prepare(`
      WITH associated(repository_id, oid, conversation_id, feature_scope, session_id, association) AS (
        SELECT repository_id, revision, NULL, NULL, NULL, 'user-confirmed' FROM knowledge_revisions
          WHERE project_id = ? AND context_id = ?
        UNION
        SELECT link.repository_id, link.oid, conversation.conversation_id, conversation.feature_scope,
          link.session_id, COALESCE(link.decision, link.confidence)
        FROM knowledge_conversations AS conversation
        JOIN activity_sessions AS session ON session.project_id = conversation.project_id
          AND json_extract(session.identity_json, '$.conversationId') = conversation.conversation_id
          AND COALESCE(json_extract(session.identity_json, '$.featureId'), '') = conversation.feature_scope
        JOIN activity_git_links AS link ON link.project_id = session.project_id AND link.session_id = session.id
        WHERE conversation.project_id = ? AND conversation.context_id = ? AND ${visibleGitSession}
          AND COALESCE(link.decision, link.confidence, 'unresolved') IN ('user-confirmed', 'explicit', 'observed')
      )
      SELECT commit_row.repository_id, commit_row.oid, commit_row.subject, commit_row.complete,
        commit_row.committed_at, associated.conversation_id, associated.feature_scope,
        associated.session_id, associated.association
      FROM associated JOIN activity_git_commits AS commit_row
        ON commit_row.project_id = ? AND commit_row.repository_id = associated.repository_id AND commit_row.oid = associated.oid
      WHERE commit_row.classification IN ('implementation', 'mixed', 'unknown')
      ORDER BY commit_row.committed_at DESC, commit_row.oid, associated.session_id
    `)
        .all(
          props.project.projectId,
          context.id,
          props.project.projectId,
          context.id,
          props.project.projectId,
        )
      const byCommit = new Map<string, typeof commitRows>()
      commitRows.forEach((row) => {
        const key = activityKey({
          parts: ['git', String(row.repository_id), String(row.oid)],
        })
        const seen = byCommit.get(key) ?? []
        seen.push(row)
        byCommit.set(key, seen)
      })
      let gitChanged = 0
      byCommit.forEach((rows, id) => {
        const row = rows[0]!
        gitChanged += writeKnowledgeRecord({
          database,
          projectId: props.project.projectId,
          contextId: context.id,
          id,
          type: 'milestone',
          title: 'Git commit ' + String(row.oid).slice(0, 12),
          description:
            String(row.subject).trim() ||
            'Git recorded a commit associated with this context.',
          confidence: 'high',
          provenance: 'recorded',
          status: 'active',
          processing: { operation: 'projection', version: 1 },
          replaceSources: true,
          sources: rows.map((entry) => ({
            kind: 'git',
            reference:
              'git:' +
              String(entry.repository_id) +
              ':' +
              String(entry.oid) +
              (entry.session_id ? ':' + String(entry.session_id) : ''),
            revision: String(entry.oid),
            occurredAt: String(entry.committed_at),
            completeness: entry.complete ? 'recorded' : 'partially_captured',
            conversationId: entry.conversation_id
              ? String(entry.conversation_id)
              : undefined,
            conversationFeatureId: entry.feature_scope
              ? String(entry.feature_scope)
              : undefined,
            sessionId: entry.session_id ? String(entry.session_id) : undefined,
            association: String(entry.association) as
              | 'user-confirmed'
              | 'explicit'
              | 'observed',
          })),
        }).changed
      })
      const staleGit = database
        .prepare(`
      DELETE FROM knowledge_records WHERE project_id = ? AND context_id = ?
        AND json_extract(processing_json, '$.operation') = 'projection'
        AND EXISTS (SELECT 1 FROM knowledge_sources WHERE record_key = row_key AND kind = 'git')
        AND id NOT IN (SELECT value FROM json_each(?))
    `)
        .run(props.project.projectId, context.id, JSON.stringify([...byCommit.keys()]))
      const uncertainGit = database
        .prepare(`
      SELECT COUNT(DISTINCT link.oid) AS count FROM knowledge_conversations AS conversation
      JOIN activity_sessions AS session ON session.project_id = conversation.project_id
        AND json_extract(session.identity_json, '$.conversationId') = conversation.conversation_id
        AND COALESCE(json_extract(session.identity_json, '$.featureId'), '') = conversation.feature_scope
      JOIN activity_git_links AS link ON link.project_id = session.project_id AND link.session_id = session.id
      WHERE conversation.project_id = ? AND conversation.context_id = ? AND ${visibleGitSession}
        AND COALESCE(link.decision, link.confidence, 'unresolved') IN ('suggested', 'strongly-inferred', 'unresolved')
    `)
        .get(props.project.projectId, context.id)
      const changed = projected.projected + gitChanged
      const removed = projected.stale + Number(staleGit.changes)
      if (changed || removed)
        database
          .prepare(
            'UPDATE knowledge_contexts SET updated_at = ? WHERE project_id = ? AND id = ?',
          )
          .run(new Date().toISOString(), props.project.projectId, context.id)
      return {
        projected: changed,
        removed,
        ambiguousGitRevisions: Number(uncertainGit?.count ?? 0),
      }
    },
  }).result
}
