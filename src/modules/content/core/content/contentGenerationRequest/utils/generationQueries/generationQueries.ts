import { resolveContentProjects } from '../../../resolveContentProjects/resolveContentProjects'
import { getDatabase } from '../../../../../../../core/database/databaseConnection/databaseConnection'
import { discoverContentOpportunities } from '../../../discoverContentOpportunities/discoverContentOpportunities'
import { opportunityFromRow } from '../../../discoverContentOpportunities/opportunityStore/opportunityStore'
import { contentError } from '../../../contentRepository/utils/contentFiles'
import { reconcileContent } from '../../../contentIndex/contentIndex'
import { type GenerationRequest } from '../generationRequestSchema/generationRequestSchema'

type Project = Awaited<ReturnType<typeof resolveContentProjects>>['project']
type RequestFor<Operation> = Extract<GenerationRequest, { operation: Operation }>

function databaseFor(project: Project) {
  return getDatabase({ repositoryRoot: project.repositoryRoot }).database
}

/** Lists unconverted opportunities, discovering new ones in each selected project first. */
export function listOpportunities(props: {
  project: Project
  projects: Project[]
  all: boolean
  request: RequestFor<'opportunities'>
}) {
  const { project, request } = props
  const database = databaseFor(project)
  const selected = props.all ? props.projects : [project]
  selected.forEach((item) => discoverContentOpportunities({ project: item }))
  const rows = database
    .prepare(`
    SELECT opportunity.* FROM content_opportunities opportunity
    WHERE project_id IN (SELECT value FROM json_each(?)) AND fingerprint <> ''
    AND NOT EXISTS (SELECT 1 FROM content_opportunity_queue q WHERE q.project_id = opportunity.project_id
      AND q.context_key = opportunity.context_key)
    AND (? IS NULL OR feature_id = ?) AND (? IS NULL OR status = ?)
    AND (? IS NULL OR updated_at >= ?) AND (? IS NULL OR updated_at < ?)
    AND (? IS NULL OR EXISTS (SELECT 1 FROM json_each(data, '$.formats') WHERE value = ?))
    AND (? IS NULL OR json_extract(data, '$.conversation.id') = ?
      OR EXISTS (SELECT 1 FROM knowledge_conversations c
        WHERE c.project_id = opportunity.project_id AND c.context_id = context_key AND c.conversation_id = ?))
    ORDER BY priority DESC, updated_at DESC, id LIMIT 31 OFFSET ?
  `)
    .all(
      JSON.stringify(selected.map((item) => item.projectId)),
      request.featureId ?? null,
      request.featureId ?? null,
      request.status ?? null,
      request.status ?? null,
      request.since ?? null,
      request.since ?? null,
      request.until ?? null,
      request.until ?? null,
      request.format ?? null,
      request.format ?? null,
      request.conversationId ?? null,
      request.conversationId ?? null,
      request.conversationId ?? null,
      request.offset,
    )
  return {
    opportunities: rows.slice(0, 30).map((row) => opportunityFromRow({ row })),
    nextOffset: rows.length > 30 ? request.offset + 30 : undefined,
  }
}

export function setOpportunityStatus(props: {
  project: Project
  request: RequestFor<'opportunity.status'>
}) {
  const { project, request } = props
  const database = databaseFor(project)
  const result = database
    .prepare(
      'UPDATE content_opportunities SET status = ? WHERE project_id = ? AND id = ?',
    )
    .run(request.status, project.projectId, request.id)
  if (!result.changes)
    contentError({ message: 'The opportunity is unavailable in this project.' })
  return { status: request.status }
}

/** Entries made from an opportunity. */
export async function relatedEntries(props: {
  project: Project
  request: RequestFor<'opportunity.related'>
}) {
  const { project, request } = props
  const database = databaseFor(project)
  await reconcileContent({ project })
  const rows = database
    .prepare(`
    SELECT e.content_id AS id, e.title, e.category, e.status FROM content_entries e
    JOIN content_facets f USING (project_id, checkout, path)
    WHERE e.project_id = ? AND e.checkout = ? AND f.kind = 'opportunity' AND f.value = ?
    ORDER BY e.updated_at DESC LIMIT 24
  `)
    .all(project.projectId, project.repositoryRoot, request.id)
  return { entries: rows }
}

/** Unsaved drafts, and saves that stalled for 20 minutes. */
export function pendingGenerations(props: { project: Project }) {
  const { project } = props
  const database = databaseFor(project)
  const rows = database
    .prepare(`
    SELECT id, json_extract(result, '$.title') AS title, updated_at AS updatedAt
    FROM content_generation_runs WHERE project_id = ? AND result IS NOT NULL
      AND (state = 'draft' OR (state = 'saving' AND updated_at < ?))
    ORDER BY updated_at DESC LIMIT 24
  `)
    .all(project.projectId, Date.now() - 20 * 60_000)
  return { drafts: rows }
}

export function discardGeneration(props: {
  project: Project
  request: RequestFor<'generation.discard'>
}) {
  const { project, request } = props
  const database = databaseFor(project)
  database
    .prepare(
      "DELETE FROM content_generation_runs WHERE project_id = ? AND id = ? AND state = 'draft'",
    )
    .run(project.projectId, request.id)
  return { discarded: true }
}

/** Entries with recovered edits from the last 14 days. */
export async function recoveryEntries(props: { project: Project }) {
  const { project } = props
  const database = databaseFor(project)
  await reconcileContent({ project })
  const rows = database
    .prepare(`
    SELECT entry.content_id AS id, entry.title, entry.category
    FROM content_draft_recovery recovery
    JOIN content_entries entry USING (project_id, checkout, content_id)
    WHERE recovery.project_id = ? AND recovery.checkout = ? AND recovery.updated_at >= ?
    ORDER BY recovery.updated_at DESC LIMIT 24
  `)
    .all(project.projectId, project.repositoryRoot, Date.now() - 14 * 86400_000)
  return { edits: rows }
}
