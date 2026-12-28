import { writingReferenceDiagnostics } from '../../writing/writingReferences/writingReferences'
import { join } from 'node:path'
import { z } from 'zod'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import {
  contentCategorySchema,
  contentIdSchema,
  editorialStatusSchema,
  type ContentDiagnostic,
  type ContentMetadata,
} from '../../../../../schemas/content.schema'
import { featureIdSchema } from '../../../../../schemas/ids'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { enforceFeatureScope } from '../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { resolveFeaturesRoot } from '../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import {
  contentPath,
  discoverContent,
  inspectContentFiles,
  loadContentDirectory,
  type ContentCandidate,
  type ContentLayout,
  type ContentMutation,
} from '../contentRepository/contentRepository'
import { mutateContentFiles } from '../contentRepository/mutateContentFiles/mutateContentFiles'
import { contentMutationSchema } from '../contentRepository/contentMutationSchemas/contentMutationSchemas'
import { contentError } from '../contentRepository/utils/contentFiles'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

export const contentQuerySchema = z.strictObject({
  featureId: featureIdSchema.optional(),
  associatedFeatureId: featureIdSchema.optional(),
  category: contentCategorySchema.optional(),
  conversationId: z.string().min(1).max(240).optional(),
  sort: z.enum(['updated', 'created']).default('updated'),
  type: z.string().max(100).optional(),
  status: editorialStatusSchema.optional(),
  context: z.string().max(240).optional(),
  tag: z.string().max(240).optional(),
  since: z.iso.datetime({ offset: true }).optional(),
  until: z.iso.datetime({ offset: true }).optional(),
  search: z.string().trim().min(1).max(240).optional(),
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().nonnegative().max(1_000_000).default(0),
})

type Index = { database: DatabaseSync; project: ActivityProject; layout: ContentLayout }

/**
 * Prefixes each entry's stamp. Changing it re-indexes every entry on the next
 * reconcile; v4 added publication facets for list views, v5 their schedule and
 * publication times for the calendar.
 */
const indexVersion = 'studio-v6:'

async function openIndex(props: { project: ActivityProject }): Promise<Index> {
  const layout = await resolveFeaturesRoot({ root: props.project.repositoryRoot })
  const { database } = getDatabase({ repositoryRoot: layout.root })
  return { database, layout, project: props.project }
}

function reconcile(props: Index & { featureId?: string; rebuild?: boolean }) {
  const { database, layout, project } = props
  const featureId = props.featureId ?? readBoundFeature().featureId
  if (featureId) enforceFeatureScope({ featureId })
  const scope = [
    project.projectId,
    project.repositoryRoot,
    featureId ?? null,
    featureId ?? null,
  ] as const
  const existing = new Map(
    database
      .prepare(`
    SELECT path, stamp FROM content_entries WHERE project_id = ? AND checkout = ?
    AND (? IS NULL OR feature_id = ?)
  `)
      .all(...scope)
      .map((row) => [String(row.path), String(row.stamp)]),
  )
  const discovered = discoverContent({ layout, featureId })
  const remove = database.prepare(
    'DELETE FROM content_entries WHERE project_id = ? AND checkout = ? AND path = ?',
  )
  const insert = database.prepare(`
    INSERT INTO content_entries (
      project_id, checkout, path, feature_id, category, stamp, content_id, fingerprint,
      title, description, content_type, status, created_at, updated_at, diagnostics, media, writing_references
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  const facet = database.prepare(
    'INSERT OR IGNORE INTO content_facets VALUES (?, ?, ?, ?, ?)',
  )
  let processed = 0
  let skipped = 0
  let removed = 0
  discovered.entries.forEach((entry) => {
    const { path } = contentPath({ root: layout.root, path: entry.path })
    const previous = existing.get(path)
    existing.delete(path)
    const key = [project.projectId, project.repositoryRoot, path] as const
    try {
      const inspection = inspectContentFiles({ layout, entry })
      if (!props.rebuild && previous === indexVersion + inspection.stamp) {
        skipped++
        return
      }
      const result = loadContentDirectory({ layout, entry, inspection })
      const metadata = result.document?.metadata
      remove.run(...key)
      insert.run(
        ...key,
        entry.featureId ?? null,
        entry.category,
        indexVersion + inspection.stamp,
        metadata?.id ?? null,
        result.document?.fingerprint ?? null,
        metadata?.title ?? null,
        metadata?.description ?? null,
        metadata?.type ?? null,
        metadata?.status ?? null,
        metadata ? new Date(metadata.createdAt).toISOString() : null,
        metadata ? new Date(metadata.updatedAt).toISOString() : null,
        JSON.stringify(result.diagnostics),
        JSON.stringify(result.media),
        JSON.stringify({
          writingProfile: metadata?.writingProfile,
          writingProfileVersion: metadata?.writingProfileVersion,
          contentStrategy: metadata?.contentStrategy,
          contentStrategyVersion: metadata?.contentStrategyVersion,
        }),
      )
      metadata?.conversations.forEach((conversation) =>
        facet.run(...key, 'conversation', conversation.id),
      )
      metadata?.generation?.opportunities.forEach((opportunity) =>
        facet.run(...key, 'opportunity', opportunity),
      )
      metadata?.features.forEach((feature) => facet.run(...key, 'feature', feature))
      metadata?.publications.forEach((publication) =>
        facet.run(
          ...key,
          'publication',
          JSON.stringify({
            destination: publication.destination,
            status: publication.status,
            scheduledAt: publication.scheduledAt,
            publishedAt: publication.publishedAt,
          }),
        ),
      )
      metadata?.schedule.forEach((send) =>
        facet.run(...key, 'schedule', JSON.stringify(send)),
      )
      if (metadata && (metadata.revisions.length || metadata.knowledgeRecords.length))
        facet.run(...key, 'evidence', 'present')
      metadata?.tags.forEach((tag) => facet.run(...key, 'tag', tag))
      metadata?.contexts.forEach((context) => facet.run(...key, 'context', context))
      processed++
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('code' in error) ||
        ![
          'ENOENT',
          'ENOTDIR',
          'EACCES',
          'EPERM',
          ERROR_CODES.conflict,
          ERROR_CODES.repositoryBoundary,
        ].includes(String(error.code))
      )
        throw error
      remove.run(...key)
      discovered.diagnostics.push({
        path,
        severity: 'error',
        message:
          'Could not inspect entry. Check its permissions and retry after filesystem changes finish.',
      })
    }
  })
  existing.forEach((_stamp, path) => {
    removed += Number(remove.run(project.projectId, project.repositoryRoot, path).changes)
  })
  return { processed, skipped, removed, diagnostics: discovered.diagnostics }
}

export async function reconcileContent(props: {
  project: ActivityProject
  featureId?: string
  rebuild?: boolean
}) {
  const index = await openIndex(props)
  return runTransaction({
    database: index.database,
    run: () =>
      reconcile({
        ...index,
        featureId: props.featureId,
        rebuild: props.rebuild,
      }),
  }).result
}

export function queryContentIndex(props: {
  projects: ActivityProject[]
  filters?: z.input<typeof contentQuerySchema>
}) {
  const query = contentQuerySchema.parse(props.filters ?? {})
  const bound = readBoundFeature().featureId
  if (bound && query.featureId) enforceFeatureScope({ featureId: query.featureId })
  if (!props.projects.length) return { entries: [], nextOffset: undefined }
  const { database } = getDatabase({ repositoryRoot: props.projects[0]!.repositoryRoot })
  const scope = props.projects.map((project) => [
    project.projectId,
    project.repositoryRoot,
  ])
  const values: SQLInputValue[] = [JSON.stringify(scope)]
  const terms = [
    `(e.project_id, e.checkout) IN (
    SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)
  )`,
  ]
  const facet = `EXISTS (SELECT 1 FROM content_facets f
    WHERE (f.project_id, f.checkout, f.path) = (e.project_id, e.checkout, e.path)
    AND f.kind = %KIND% AND f.value = ?)`
  const filters: [string, string | undefined][] = [
    ['e.feature_id = ?', bound ?? query.featureId],
    ['e.category = ?', query.category],
    ['e.content_type = ?', query.type],
    ['e.status = ?', query.status],
    [facet.replace('%KIND%', "'context'"), query.context],
    [facet.replace('%KIND%', "'tag'"), query.tag],
    [
      `EXISTS (
      SELECT 1 FROM content_facets f
      LEFT JOIN knowledge_conversations k ON f.kind = 'context'
        AND k.project_id = f.project_id AND k.context_id = f.value
      WHERE (f.project_id, f.checkout, f.path) = (e.project_id, e.checkout, e.path)
        AND CASE f.kind WHEN 'conversation' THEN f.value WHEN 'context' THEN k.conversation_id END = ?
    )`,
      query.conversationId,
    ],
    ['e.updated_at >= ?', query.since && new Date(query.since).toISOString()],
    ['e.updated_at < ?', query.until && new Date(query.until).toISOString()],
    [
      "instr(lower(e.title || ' ' || coalesce(e.description, '')), lower(?)) > 0",
      query.search,
    ],
  ]
  filters.forEach(([term, value]) => {
    if (value !== undefined) {
      terms.push(term)
      values.push(value)
    }
  })
  if (query.associatedFeatureId) {
    if (bound) enforceFeatureScope({ featureId: query.associatedFeatureId })
    terms.push(`(e.feature_id = ? OR ${facet.replace('%KIND%', "'feature'")})`)
    values.push(query.associatedFeatureId, query.associatedFeatureId)
  }
  const rows = database
    .prepare(`
    SELECT e.*, (SELECT count(*) FROM content_entries other
      WHERE other.project_id = e.project_id AND other.checkout = e.checkout
      AND other.content_id = e.content_id AND (? IS NULL OR other.feature_id = ?)
    ) AS matches, EXISTS (SELECT 1 FROM content_facets f
      WHERE (f.project_id, f.checkout, f.path) = (e.project_id, e.checkout, e.path)
        AND f.kind IN ('context', 'conversation', 'feature', 'evidence')) AS has_context,
      (SELECT json_group_array(f.value) FROM content_facets f
        WHERE (f.project_id, f.checkout, f.path) = (e.project_id, e.checkout, e.path)
          AND f.kind = 'publication') AS publications
    FROM content_entries e WHERE ${terms.join(' AND ')}
    ORDER BY ${query.sort === 'created' ? 'e.created_at' : 'e.updated_at'} DESC, e.project_id, e.checkout, e.path
    LIMIT ? OFFSET ?
  `)
    .all(bound ?? null, bound ?? null, ...values, query.limit + 1, query.offset)
  const entries = rows.slice(0, query.limit).map((row) => {
    const diagnostics = JSON.parse(String(row.diagnostics)) as ContentDiagnostic[]
    diagnostics.push(
      ...writingReferenceDiagnostics({
        store: {
          database,
          project: {
            projectId: String(row.project_id),
            repositoryRoot: String(row.checkout),
          },
        },
        path: String(row.path),
        metadata: JSON.parse(String(row.writing_references)),
      }).diagnostics,
    )
    if (Number(row.matches) > 1)
      diagnostics.push({
        path: String(row.path),
        severity: 'error',
        message:
          'Duplicate content ID in this project. Assign a new ID to the copied entry.',
      })
    return {
      projectId: String(row.project_id),
      path: String(row.path),
      featureId: row.feature_id,
      category: row.category,
      id: row.content_id,
      title: row.title,
      description: row.description,
      type: row.content_type,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      fingerprint: row.fingerprint,
      diagnostics,
      media: JSON.parse(String(row.media)),
      hasContext: Boolean(row.has_context),
      publications: (JSON.parse(String(row.publications ?? '[]')) as string[]).map(
        (value) =>
          JSON.parse(value) as {
            destination: string
            status: ContentMetadata['publications'][number]['status']
            scheduledAt?: string
            publishedAt?: string
          },
      ),
    }
  })
  return {
    entries,
    nextOffset: rows.length > query.limit ? query.offset + query.limit : undefined,
  }
}

function lookup(props: Index & { id: string }): { entry: ContentCandidate } {
  const id = contentIdSchema.parse(props.id)
  const bound = readBoundFeature().featureId
  const rows = props.database
    .prepare(`
    SELECT path, feature_id, category FROM content_entries
    WHERE project_id = ? AND checkout = ? AND content_id = ?
    AND (? IS NULL OR feature_id = ?) LIMIT 2
  `)
    .all(
      props.project.projectId,
      props.project.repositoryRoot,
      id,
      bound ?? null,
      bound ?? null,
    )
  if (rows.length > 1)
    contentError({
      message: 'Duplicate content ID. Assign a new ID to the copied entry and retry.',
      code: ERROR_CODES.conflict,
    })
  const row = rows[0]
  if (!row)
    contentError({
      message:
        'Content entry was not found. Inspect the content list for validation diagnostics.',
      code: ERROR_CODES.selectionNotFound,
    })
  return {
    entry: {
      path: join(props.layout.root, String(row.path)),
      category: contentCategorySchema.parse(row.category),
      featureId: row.feature_id ? String(row.feature_id) : undefined,
    },
  }
}

function readEntry(props: Index & { entry: ContentCandidate; id: string }) {
  const result = loadContentDirectory({ layout: props.layout, entry: props.entry })
  if (result.document?.metadata.id !== props.id)
    contentError({
      message: 'The indexed entry changed. Reload the content list and retry.',
      code: ERROR_CODES.conflict,
    })
  return {
    entry: {
      id: props.id,
      path: result.path,
      featureId: props.entry.featureId,
      category: props.entry.category,
      metadata: result.document.metadata,
      body: result.document.body,
      fingerprint: result.document.fingerprint,
      token: result.token,
      diagnostics: [
        ...result.diagnostics,
        ...writingReferenceDiagnostics({
          store: { database: props.database, project: props.project },
          path: result.path,
          metadata: result.document.metadata,
        }).diagnostics,
      ],
      media: result.media,
    },
  }
}

/** The ids of the posts at these repository paths (entry folders), keyed by path. */
export async function postIdsAtPaths(props: {
  project: ActivityProject
  paths: string[]
}): Promise<{ ids: Record<string, string> }> {
  if (!props.paths.length) return { ids: {} }
  const index = await openIndex(props)
  return runTransaction({
    database: index.database,
    run: () => {
      reconcile(index)
      const select = index.database.prepare(`
        SELECT content_id FROM content_entries
        WHERE project_id = ? AND checkout = ? AND path = ? AND category = 'posts'
        AND content_id IS NOT NULL LIMIT 1
      `)
      const ids: Record<string, string> = {}
      for (const path of new Set(props.paths)) {
        const row = select.get(
          index.project.projectId,
          index.project.repositoryRoot,
          path,
        )
        if (row?.content_id) ids[path] = String(row.content_id)
      }
      return { ids }
    },
  }).result
}

export async function loadContent(props: { project: ActivityProject; id: string }) {
  const index = await openIndex(props)
  return runTransaction({
    database: index.database,
    run: () => {
      reconcile(index)
      return readEntry({ ...index, ...lookup({ ...index, id: props.id }), id: props.id })
    },
  }).result
}

export async function mutateContent(props: {
  project: ActivityProject
  request: ContentMutation
  attachment?: Buffer
  createId?: string
  beforeWrite?: () => void
}) {
  const request = contentMutationSchema.parse(props.request)
  const index = await openIndex(props)
  return runTransaction({
    database: index.database,
    run: () => {
      reconcile(index)
      const entry =
        request.action === 'create'
          ? undefined
          : lookup({ ...index, id: request.id }).entry
      props.beforeWrite?.()
      if (request.action === 'create' && props.createId) {
        const existing = index.database
          .prepare(
            'SELECT content_id FROM content_entries WHERE project_id = ? AND checkout = ? AND content_id = ?',
          )
          .get(props.project.projectId, props.project.repositoryRoot, props.createId)
        if (existing)
          return readEntry({
            ...index,
            ...lookup({ ...index, id: props.createId }),
            id: props.createId,
          })
      }
      const changed = mutateContentFiles({
        layout: index.layout,
        request,
        entry,
        attachment: props.attachment,
        createId: props.createId,
      })
      reconcile(index)
      return changed.entry
        ? readEntry({ ...index, entry: changed.entry, id: changed.id })
        : { removed: changed.id }
    },
  }).result
}
