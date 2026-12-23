import type { GenerationInput } from '../../../../../../schemas/contentGeneration.schema'
import { validateGeneratedClaims } from '../../validateGeneratedClaims/validateGeneratedClaims'
import { assembleGenerationEvidence } from '../../assembleGenerationEvidence/assembleGenerationEvidence'
import { resolveWritingContext } from '../../../writing/writingContext/writingContext'
import type { ActivityProject } from '../../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../../core/database/databaseConnection/databaseConnection'
import { checkWritingCredentials } from '../../../writing/checkWritingCredentials/checkWritingCredentials'
import { contentError } from '../../contentRepository/utils/contentFiles'
import { loadContent, mutateContent } from '../../contentIndex/contentIndex'
import { runTransaction } from '../../../../../../core/database/runTransaction/runTransaction'
import { getRun, abandonedAfter } from '../contentGenerationRuns/contentGenerationRuns'

export type GeneratedDraft = {
  id: string
  category: GenerationInput['category']
  title: string
  body: string
  validation: ReturnType<typeof validateGeneratedClaims>
  media: string[]
  editorialNotes: string[]
  references: Awaited<
    ReturnType<typeof assembleGenerationEvidence>
  >['evidence']['sourceReferences']
  featureId?: string
  release: Awaited<ReturnType<typeof assembleGenerationEvidence>>['evidence']['release']
  profile: ReturnType<typeof resolveWritingContext>['context']['profile']
  strategy: { id: string; version: number; format: string; destination?: string }
  audience: string[]
  fingerprint: string
  model: { id: string; name: string; provider: string; mechanism: string }
  instructionVersion: number
  generatedAt: string
  related?: { id: string; token: string; category: GenerationInput['category'] }
}

export async function saveContentGeneration(props: {
  project: ActivityProject
  id: string
  title: string
  body: string
  applyToExisting: boolean
}) {
  const projectId = props.project.projectId
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const { draft, row } = getRun({ database, projectId, id: props.id })
  checkWritingCredentials({ value: [props.title, props.body] })
  const writeId = props.applyToExisting ? draft.related?.id : draft.id
  if (!writeId || (props.applyToExisting && draft.category !== draft.related?.category))
    contentError({
      message: 'Select an existing entry of the same category to apply this revision.',
    })
  if (row.state === 'saved')
    return { contentId: String(row.content_id), category: draft.category }
  const previous = await loadContent({ project: props.project, id: writeId }).catch(
    () => undefined,
  )
  if (previous?.entry.metadata.generation?.id === draft.id) {
    database
      .prepare(`
      UPDATE content_generation_runs SET state = 'saved', content_id = ?, updated_at = ?, edit_json = NULL
      WHERE project_id = ? AND id = ? AND state IN ('draft', 'saving')
    `)
      .run(writeId, Date.now(), projectId, props.id)
    return { contentId: writeId, category: draft.category }
  }
  const { selectors } = JSON.parse(String(row.inputs)) as {
    selectors: GenerationInput['sources']
  }
  if (selectors) {
    const { evidence } = await assembleGenerationEvidence({
      project: props.project,
      sources: selectors,
    })
    if (evidence.fingerprint !== draft.fingerprint)
      contentError({
        message:
          'Development evidence or the selected entry changed. Generate a new draft before saving.',
      })
  }
  const state = database
    .prepare(`
    UPDATE content_generation_runs SET state = 'saving', updated_at = ?
    WHERE project_id = ? AND id = ? AND (state = 'draft' OR (state = 'saving' AND updated_at < ?))
  `)
    .run(Date.now(), projectId, props.id, Date.now() - abandonedAfter)
  if (!state.changes)
    contentError({ message: 'This draft is being saved or is unavailable.' })
  const fields = {
    title: props.title,
    type: draft.strategy.format,
    status: 'draft' as const,
    contexts: [
      ...new Set([
        ...(previous?.entry.metadata.contexts ?? []),
        ...draft.references.contexts,
      ]),
    ].slice(0, 64),
    knowledgeRecords: [
      ...new Set([
        ...(previous?.entry.metadata.knowledgeRecords ?? []),
        ...draft.references.records,
      ]),
    ].slice(0, 64),
    conversations: [
      ...new Map(
        [
          ...(previous?.entry.metadata.conversations ?? []),
          ...draft.references.conversations,
        ].map((item) => [JSON.stringify([item.featureId, item.id]), item]),
      ).values(),
    ].slice(0, 64),
    revisions: [
      ...new Set([
        ...(previous?.entry.metadata.revisions ?? []),
        ...draft.references.revisions,
      ]),
    ].slice(0, 64),
    features: [
      ...new Set([
        ...(previous?.entry.metadata.features ?? []),
        ...draft.references.features,
      ]),
    ].slice(0, 64),
    writingProfile: draft.profile.id,
    writingProfileVersion: String(draft.profile.version),
    contentStrategy: draft.strategy.id,
    contentStrategyVersion: String(draft.strategy.version),
    generation: {
      id: draft.id,
      opportunities: [
        ...new Set([
          ...draft.references.opportunities,
          ...(previous?.entry.metadata.generation?.opportunities ?? []),
        ]),
      ].slice(0, 8),
    },
  }
  try {
    await mutateContent({
      project: props.project,
      createId: props.applyToExisting ? undefined : draft.id,
      beforeWrite: () => {
        const ready = database
          .prepare(
            "SELECT 1 FROM content_generation_runs WHERE project_id = ? AND id = ? AND state = 'saving'",
          )
          .get(projectId, props.id)
        if (!ready)
          contentError({
            message: 'This draft’s sources were invalidated before saving.',
          })
      },
      request:
        props.applyToExisting && draft.related
          ? {
              action: 'update',
              id: writeId,
              expected: draft.related.token,
              fields,
              body: props.body,
            }
          : {
              action: 'create',
              category: draft.category,
              featureId: draft.featureId,
              fields: {
                ...fields,
                audience: draft.audience.slice(0, 64),
                destinations: draft.strategy.destination
                  ? [draft.strategy.destination]
                  : [],
                relatedPosts: draft.related ? [draft.related.id] : [],
              },
              body: props.body,
              slug:
                new Date(draft.generatedAt).toISOString().slice(0, 10) + '-' + draft.id,
            },
    })
    runTransaction({
      database,
      run: () => {
        database
          .prepare(`
          UPDATE content_generation_runs SET state = 'saved', content_id = ?, updated_at = ?, edit_json = NULL
          WHERE project_id = ? AND id = ? AND state = 'saving'
        `)
          .run(writeId, Date.now(), projectId, props.id)
        draft.references.opportunities.forEach((opportunity) =>
          database
            .prepare(`
          UPDATE content_opportunities SET status = 'converted' WHERE project_id = ? AND id = ?
          AND status IN ('selected', 'suggested')
        `)
            .run(projectId, opportunity),
        )
      },
    })
    return { contentId: writeId, category: draft.category }
  } catch (error) {
    database
      .prepare(`
      UPDATE content_generation_runs SET state = 'draft', updated_at = ?
      WHERE project_id = ? AND id = ? AND state = 'saving'
    `)
      .run(Date.now(), projectId, props.id)
    throw error
  }
}

export function readContentGeneration(props: { project: ActivityProject; id: string }) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const { row, draft } = getRun({
    database,
    projectId: props.project.projectId,
    id: props.id,
  })
  return {
    draft,
    contentId: row.content_id ? String(row.content_id) : undefined,
    edits: row.edit_json
      ? (JSON.parse(String(row.edit_json)) as { title: string; body: string })
      : undefined,
    metrics: row.metrics
      ? (JSON.parse(String(row.metrics)) as Record<string, unknown>)
      : {},
  }
}

export function recoverGeneratedEdits(props: {
  project: ActivityProject
  id: string
  title: string
  body: string
}) {
  checkWritingCredentials({ value: [props.title, props.body] })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const update = database
    .prepare(`
    UPDATE content_generation_runs SET edit_json = ?, updated_at = ?
    WHERE project_id = ? AND id = ? AND state = 'draft'
  `)
    .run(
      JSON.stringify({ title: props.title, body: props.body }),
      Date.now(),
      props.project.projectId,
      props.id,
    )
  if (!update.changes)
    contentError({
      message: 'This private draft is unavailable or its sources were invalidated.',
    })
  return { recovered: true }
}
