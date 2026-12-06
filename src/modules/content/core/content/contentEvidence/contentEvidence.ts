import { readConversationCompleteness } from '../../../../../core/activity/conversationContext/conversationContext'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { getKnowledgeContext } from '../../../../../core/knowledge/manageKnowledgeContext/manageKnowledgeContext'
import { readKnowledge } from '../../../../../core/knowledge/readKnowledge/readKnowledge'
import { readKnowledgeSnapshot } from '../../../../../core/knowledge/writeKnowledgeSnapshot/writeKnowledgeSnapshot'
import { loadContent } from '../contentIndex/contentIndex'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

export async function contentEvidence(props: { project: ActivityProject; id: string }) {
  const { entry } = await loadContent(props)
  const bound = readBoundFeature().featureId
  const limit = 30
  const { metadata } = entry
  const unavailable: { kind: string; id: string; reason: string }[] = []
  const report = (kind: string, id: string, reason: string) =>
    unavailable.push({ kind, id, reason })
  const contextIds = metadata.contexts.slice(0, 12)
  const contexts = await Promise.all(
    contextIds.map(async (id) => {
      if (bound && id !== 'feature:' + bound) {
        report('context', id, 'outside-feature-scope')
        return []
      }
      let context: ReturnType<typeof getKnowledgeContext>['context'] | undefined
      try {
        context = getKnowledgeContext({ project: props.project, contextId: id }).context
      } catch (error) {
        if (
          !(error instanceof Error) ||
          error.message !== 'Development context was not found in this project.'
        )
          throw error
        report('context', id, 'missing')
      }
      // Check the snapshot's deletion marker without returning material from its body.
      const snapshot = await readKnowledgeSnapshot({
        project: props.project,
        contextId: id,
        featureId: context?.featureId ?? entry.featureId,
      }).catch(() => undefined)
      if (snapshot?.referencesDeletedSource)
        report('context-snapshot', id, 'permanently-deleted-source')
      return context ? [context] : []
    }),
  )
  const explicit = metadata.knowledgeRecords.slice(0, limit)
  const selected = explicit.length
    ? readKnowledge({ project: props.project, query: { recordIds: explicit, limit } })
    : { records: [], truncated: false }
  const missing = explicit.filter(
    (id) => !selected.records.some((item) => item.id === id),
  )
  missing.forEach((id) => report('knowledge-record', id, 'missing-or-invalidated'))
  const records = [...selected.records]
  let truncated = selected.truncated
  contexts.flat().forEach((context) => {
    const found = readKnowledge({
      project: props.project,
      query: { contextId: context.id, limit },
    })
    truncated ||= found.truncated
    found.records.forEach((item) => {
      if (
        records.some(
          (existing) => existing.id === item.id && existing.contextId === item.contextId,
        )
      )
        return
      if (records.length >= limit) truncated = true
      else records.push(item)
    })
  })
  const conversations = metadata.conversations.slice(0, limit).flatMap((item) => {
    if (bound && item.featureId !== bound) {
      report('conversation', item.id, 'outside-feature-scope')
      return []
    }
    const { completeness } = readConversationCompleteness({
      project: props.project,
      conversationId: item.id,
      featureId: item.featureId,
    })
    if (completeness.deleted) report('conversation', item.id, 'permanently-deleted')
    else if (
      completeness.sourceStatus === 'missing' ||
      completeness.sourceStatus === 'unknown'
    )
      report('conversation', item.id, completeness.sourceStatus)
    return [{ ...item, completeness }]
  })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const revisions = [
    ...new Set([
      ...metadata.revisions,
      ...(metadata.release?.verifiedRevisions ?? []),
      ...(metadata.release?.mergedRevisions ?? []),
    ]),
  ]
  const features = [
    ...new Set([...metadata.features, ...(entry.featureId ? [entry.featureId] : [])]),
  ]
  const revisionIds = revisions.slice(0, limit)
  const featureIds = features.slice(0, limit).filter((id) => !bound || id === bound)
  const revisionEvidence = database
    .prepare(`
    SELECT DISTINCT oid AS revision, classification, committed_at AS committedAt
    FROM activity_git_commits WHERE project_id = ?
    AND oid IN (SELECT value FROM json_each(?))
    AND (? IS NULL OR EXISTS (
      SELECT 1 FROM activity_git_feature_evidence f WHERE f.project_id = activity_git_commits.project_id
      AND f.oid = activity_git_commits.oid AND f.feature_id = ?
    ))
    ORDER BY committed_at DESC LIMIT 31
  `)
    .all(
      props.project.projectId,
      JSON.stringify(revisionIds),
      bound ?? null,
      bound ?? null,
    )
  revisionIds
    .filter((id) => !revisionEvidence.some((item) => item.revision === id))
    .forEach((id) => report('revision', id, 'unavailable-in-project-activity'))
  const reviewIds = metadata.release?.approvedMergeReviews ?? []
  const milestones = database
    .prepare(`
    SELECT feature_id AS featureId, kind, occurred_at AS occurredAt, oid AS revision, source_ref AS source
    FROM activity_git_feature_evidence WHERE project_id = ?
    AND (? IS NULL OR feature_id = ?)
    AND (feature_id IN (SELECT value FROM json_each(?))
      OR oid IN (SELECT value FROM json_each(?))
      OR EXISTS (SELECT 1 FROM json_each(?) WHERE
        substr(source_ref, 1, length('.agent-center/merge-reviews.json#' || value) + 1)
        = '.agent-center/merge-reviews.json#' || value || '#'
        OR source_ref = '.agent-center/merge-reviews.json#' || value))
    ORDER BY occurred_at DESC LIMIT 31
  `)
    .all(
      props.project.projectId,
      bound ?? null,
      bound ?? null,
      JSON.stringify(featureIds),
      JSON.stringify(revisionIds),
      JSON.stringify(reviewIds.slice(0, limit)),
    )
  const retained = records.filter((item) => {
    const invalid = item.sources.some(
      (source) =>
        source.conversationId &&
        readConversationCompleteness({
          project: props.project,
          conversationId: source.conversationId,
          featureId: source.conversationFeatureId,
        }).completeness.deleted,
    )
    if (invalid) report('knowledge-record', item.id, 'permanently-deleted-source')
    return !invalid
  })
  return {
    evidence: {
      contexts: contexts.flat(),
      records: retained,
      conversations,
      revisions: revisionEvidence.slice(0, limit),
      milestones: milestones.slice(0, limit),
      releaseReferences: metadata.release,
      unavailable,
      truncated:
        truncated ||
        [
          metadata.knowledgeRecords.length,
          metadata.conversations.length,
          revisions.length,
          features.length,
          revisionEvidence.length,
          milestones.length,
          reviewIds.length,
        ].some((count) => count > limit) ||
        metadata.contexts.length > contextIds.length,
    },
  }
}
