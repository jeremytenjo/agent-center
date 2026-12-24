import { featureIdSchema } from '../../../../../../../schemas/ids'
import { gitObjectId } from '../../../../../../../core/activity/gitActivity/contract'
import { gitFeatureEvidenceSchema } from '../../../../../../../core/activity/gitActivity/gitEvidence/gitEvidence'
import { readGit } from '../../../../../../../core/activity/gitActivity/readGitRepository/readGitRepository'
import { loadContent } from '../../../contentIndex/contentIndex'
import { opportunityFromRow } from '../../../discoverContentOpportunities/opportunityStore/opportunityStore'
import { contentError } from '../../../contentRepository/utils/contentFiles'
import type { EvidenceContext } from '../evidenceContext/evidenceContext'

/** The selected opportunities (or the recap's), adding their sources to the package. */
export function selectOpportunities(context: EvidenceContext) {
  const {
    sources,
    database,
    projectId,
    contextIds,
    recordIds,
    featureIds,
    revisions,
    conversationSources,
  } = context
  const automaticRecap = sources.recap
    ? database
        .prepare(`
      SELECT id FROM content_opportunities AS opportunity
      WHERE project_id = ? AND fingerprint <> '' AND status IN ('suggested', 'selected', 'converted')
        AND NOT EXISTS (SELECT 1 FROM content_opportunity_queue q WHERE q.project_id = opportunity.project_id
          AND q.context_key = opportunity.context_key)
      ORDER BY updated_at DESC, priority DESC, id LIMIT 6
    `)
        .all(projectId)
        .map((row) => String(row.id))
    : []
  const opportunities = [...new Set([...sources.opportunityIds, ...automaticRecap])]
    .slice(0, 8)
    .map((id) => {
      const row = database
        .prepare(`
      SELECT * FROM content_opportunities AS opportunity WHERE project_id = ? AND id = ? AND fingerprint <> ''
      AND NOT EXISTS (SELECT 1 FROM content_opportunity_queue q WHERE q.project_id = opportunity.project_id
        AND q.context_key = opportunity.context_key)
    `)
        .get(projectId, id)
      if (!row)
        contentError({
          message: 'An opportunity changed or is unavailable. Refresh its evidence.',
        })
      const opportunity = opportunityFromRow({ row })
      if (opportunity.recordIds.length) contextIds.add(opportunity.contextKey)
      opportunity.recordIds.forEach((record) => recordIds.add(record))
      opportunity.revisions?.forEach((revision) => revisions.add(revision))
      if (opportunity.featureId) featureIds.add(opportunity.featureId)
      if (opportunity.conversation)
        conversationSources.push({
          id: opportunity.conversation.id,
          featureId: opportunity.conversation.featureId,
          selected: false,
        })
      return opportunity
    })
  return { opportunities }
}

/** The existing entry the generation revises, adding its sources. */
export async function selectRelatedContent(context: EvidenceContext) {
  const {
    project,
    sources,
    database,
    projectId,
    contextIds,
    recordIds,
    featureIds,
    revisions,
  } = context
  const related = sources.contentId
    ? (await loadContent({ project: project, id: sources.contentId })).entry
    : undefined
  const invalidated =
    related?.metadata.generation &&
    database
      .prepare(
        "SELECT 1 FROM content_generation_runs WHERE project_id = ? AND id = ? AND state = 'invalidated'",
      )
      .get(projectId, related.metadata.generation.id)
  if (invalidated)
    contentError({
      message:
        'The selected generated entry references invalidated sources. Select current development evidence.',
    })
  related?.metadata.contexts.slice(0, 8).forEach((id) => contextIds.add(id))
  related?.metadata.knowledgeRecords.slice(0, 16).forEach((id) => recordIds.add(id))
  related?.metadata.revisions.slice(0, 24).forEach((id) => revisions.add(id))
  related?.metadata.features.slice(0, 8).forEach((id) => featureIds.add(id))
  if (related?.featureId) featureIds.add(related.featureId)
  return { related }
}

/** The revisions of a selected Git range, at most 30. */
export async function selectRangeRevisions(context: EvidenceContext) {
  const { project, sources, revisions } = context
  const rangeIds: string[] = []
  if (sources.range) {
    const range = sources.range.from + '..' + sources.range.to
    await readGit({
      root: project.repositoryRoot,
      args: ['merge-base', '--is-ancestor', sources.range.from, sources.range.to],
      maxBuffer: 1024,
    }).catch(() =>
      contentError({ message: 'Choose an ancestor and descendant for the Git range.' }),
    )
    const { stdout } = await readGit({
      root: project.repositoryRoot,
      args: ['rev-list', '--max-count=31', range, '--'],
      maxBuffer: 4096,
    })
    const ids = stdout
      .trim()
      .split('\n')
      .filter((id) => gitObjectId.test(id))
    if (!ids.length || ids.length > 30)
      contentError({
        message: 'Select a Git range containing between one and 30 revisions.',
      })
    rangeIds.push(...ids)
    ids.forEach((id) => revisions.add(id))
  }
  return { rangeIds }
}

/**
 * Recorded milestones of the package's features and selected merge reviews.
 * Every selected review must have a recorded merge linked to its approval.
 */
export function selectMilestones(context: EvidenceContext) {
  const { sources, database, projectId, contextQuery, contextIds, featureIds } = context
  contextIds.forEach((id) => {
    const context = contextQuery.get(projectId, id)
    if (context?.feature_id) featureIds.add(featureIdSchema.parse(context.feature_id))
  })
  const reviewRefs = [
    ...new Set([
      ...(sources.mergeReview ? [sources.mergeReview] : []),
      ...(sources.mergeReviews ?? []),
    ]),
  ].map((id) => '.agent-center/merge-reviews.json#' + id)
  const featureFilter = JSON.stringify([...featureIds])
  const reviewFilter = JSON.stringify(reviewRefs)
  const milestoneRows = database
    .prepare(`
    WITH selected_reviews AS (SELECT value AS ref FROM json_each(?))
    SELECT id, evidence_json FROM activity_git_feature_evidence
    WHERE project_id = ? AND (feature_id IN (SELECT value FROM json_each(?))
      OR EXISTS (SELECT 1 FROM selected_reviews WHERE source_ref = ref OR substr(source_ref, 1, length(ref) + 1) = ref || '#'))
    AND kind IN ('task-verified', 'decision-approved', 'merge-approved', 'merged')
    ORDER BY (source_ref IN (SELECT ref FROM selected_reviews)) DESC, occurred_at DESC, id LIMIT 24
  `)
    .all(reviewFilter, projectId, featureFilter)
  reviewRefs.forEach((ref) => {
    if (
      !milestoneRows.some((row) => {
        const value = gitFeatureEvidenceSchema.parse(
          JSON.parse(String(row.evidence_json)),
        )
        return value.sourceRef === ref && value.kind === 'merged' && value.approvalRef
      })
    )
      contentError({
        message: 'A selected review has no recorded merge linked to its approval.',
      })
  })
  return { milestoneRows }
}
