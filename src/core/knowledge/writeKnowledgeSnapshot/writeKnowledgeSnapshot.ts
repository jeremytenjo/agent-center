import { createHash, randomUUID } from 'node:crypto'
import {
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { z } from 'zod'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { checkContentDirectory } from '../../../modules/content/core/coreHooks'
import { runTransaction } from '../../database/runTransaction/runTransaction'
import type { ActivityProject } from '../../activity/projectActivity/projectActivity'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'
import { getKnowledgeContext } from '../manageKnowledgeContext/manageKnowledgeContext'
import { readKnowledge } from '../readKnowledge/readKnowledge'
import {
  knowledgeSourceSchema,
  knowledgeContextId,
} from '../../../schemas/knowledge.schema'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'

const sha256 = (props: { text: string }) =>
  createHash('sha256').update(props.text).digest('hex')
const fileName = (props: { contextId: string }) =>
  props.contextId.replace(':', '-') + '.md'
const escapeMarkdown = (props: { text: string }) =>
  props.text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\`*_[\]{}#|!~]/g, '\\$&')
    .replace(/\n[ \t]*\n+/g, '\n\n')
    .trim()
    .split('\n')
    .map((line) => line.trim().replace(/^([-+]|\d+[.)])(?= )/, '\\$1'))
    .join('\n')

async function snapshotLocation(props: {
  project: ActivityProject
  featureId?: string
  contextId: string
}) {
  const root = realpathSync(props.project.repositoryRoot)
  let ownership = root
  if (props.featureId) {
    const { featuresRoot } = await resolveFeaturesRoot({ root, refresh: true })
    const feature = await resolveFeatureDirectory({
      featuresRoot,
      featureId: props.featureId,
    })
    ownership = join(featuresRoot, props.featureId)
    if (feature.featureDirectory !== ownership)
      throw new Error(
        'Feature snapshot ownership must be a direct directory in the configured feature root.',
      )
  }
  const directory = join(ownership, 'content', 'context')
  return {
    root,
    directory,
    file: join(directory, fileName({ contextId: props.contextId })),
  }
}

function renderSnapshot(props: {
  project: ActivityProject
  contextId: string
  recordIds?: string[]
}) {
  const { context } = getKnowledgeContext(props)
  const { records, truncated } = readKnowledge({
    project: props.project,
    query: { contextId: context.id, limit: 100, recordIds: props.recordIds },
  })
  if (
    !records.length ||
    (props.recordIds && new Set(props.recordIds).size !== records.length)
  )
    throw new Error('Select existing knowledge records from this context.')
  if (truncated || records.some((record) => record.sourcesTruncated))
    throw new Error(
      'Select a bounded set of records with complete source references for this snapshot.',
    )
  const sources = [
    ...new Map(
      records
        .flatMap((record) => record.sources)
        .map(({ capture: _capture, ...source }) => [JSON.stringify(source), source]),
    ).values(),
  ]
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const privateScopes = database
    .prepare(`
    SELECT DISTINCT input.conversation_id, input.feature_scope FROM knowledge_private_inputs AS input
    JOIN knowledge_records AS record ON record.row_key = input.record_key
    WHERE record.project_id = ? AND record.context_id = ? AND record.id IN (SELECT value FROM json_each(?))
    ORDER BY input.conversation_id, input.feature_scope
  `)
    .all(
      props.project.projectId,
      context.id,
      JSON.stringify(records.map((record) => record.id)),
    )
  const privateInputs = privateScopes.map((row) =>
    sha256({
      text: JSON.stringify([
        row.conversation_id,
        String(row.conversation_id).startsWith('external:') ? '' : row.feature_scope,
      ]),
    }),
  )
  const meta = {
    schema: 1,
    context: context.id,
    feature: context.featureId ?? null,
    title: context.title,
    sources,
    privateInputs,
  }
  const frontmatter = Object.entries(meta)
    .map(([key, value]) => key + ': ' + JSON.stringify(value))
    .join('\n')
  const body = records
    .map((record) =>
      [
        '## ' + escapeMarkdown({ text: record.title.replace(/\s+/g, ' ') }),
        '',
        record.type +
          ' · ' +
          record.provenance +
          ' · ' +
          record.confidence +
          ' confidence' +
          (record.status === 'superseded' ? ' · superseded' : ''),
        '',
        escapeMarkdown({ text: record.description }),
        '',
        'Sources',
        ...record.sources.map(
          (source) =>
            '- ' + escapeMarkdown({ text: source.reference.replace(/\s+/g, ' ') }),
        ),
      ].join('\n'),
    )
    .join('\n\n')
  const markdown =
    '---\n' +
    frontmatter +
    '\n---\n\n# ' +
    escapeMarkdown({ text: context.title.replace(/\s+/g, ' ') }) +
    '\n\n' +
    body +
    '\n'
  if (Buffer.byteLength(markdown) > 240_000)
    throw new Error('Select fewer knowledge records for this repository snapshot.')
  return { markdown, digest: sha256({ text: markdown }), featureId: context.featureId }
}

export async function writeKnowledgeSnapshot(props: {
  project: ActivityProject
  contextId: string
  recordIds?: string[]
  approvedDigest?: string
}) {
  if (props.approvedDigest && readBoundFeature().featureId)
    throw new Error('Writing tracked context requires project-level authorization.')
  const { context } = getKnowledgeContext(props)
  const location = await snapshotLocation({
    project: props.project,
    featureId: context.featureId,
    contextId: context.id,
  })
  const path = relative(location.root, location.file).split(sep).join('/')
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  return runTransaction({
    database,
    run: () => {
      const snapshot = renderSnapshot(props)
      if (snapshot.featureId !== context.featureId)
        throw new Error('Context ownership changed during snapshot preparation.')
      if (!props.approvedDigest)
        return {
          path,
          digest: snapshot.digest,
          markdown: snapshot.markdown,
          written: false,
        }
      if (snapshot.digest !== props.approvedDigest)
        throw new Error(
          'The snapshot changed. Preview it again before authorizing a repository write.',
        )
      checkContentDirectory({
        root: location.root,
        path: location.directory,
        create: true,
      })
      const existing = lstatSync(location.file, { throwIfNoEntry: false })
      if (existing && !existing.isFile())
        throw new Error('Context snapshot must be a regular Markdown file.')
      if (existing) {
        const onDisk = sha256({
          text: readBoundedSnapshot({ file: location.file }).markdown,
        })
        const indexed = database
          .prepare(
            'SELECT digest FROM knowledge_snapshots WHERE project_id = ? AND path = ?',
          )
          .get(props.project.projectId, path)?.digest
        if (onDisk !== snapshot.digest && onDisk !== indexed)
          throw new Error(
            'The existing snapshot has unindexed changes. Review and index it before replacing it.',
          )
      }
      const scratch = join(location.directory, '.context-' + randomUUID() + '.tmp')
      try {
        writeFileSync(scratch, snapshot.markdown, { flag: 'wx', mode: 0o644 })
        renameSync(scratch, location.file)
      } finally {
        rmSync(scratch, { force: true })
      }
      database
        .prepare(`
      INSERT INTO knowledge_snapshots VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, path) DO UPDATE SET digest = excluded.digest, published_at = excluded.published_at
    `)
        .run(
          props.project.projectId,
          path,
          context.id,
          context.featureId ?? null,
          snapshot.digest,
          new Date().toISOString(),
        )
      return { path, digest: snapshot.digest, written: true }
    },
  }).result
}

function readBoundedSnapshot(props: { file: string }) {
  const fd = openSync(
    props.file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )
  let markdown: string
  try {
    const info = fstatSync(fd)
    if (!info.isFile() || info.size > 240_000)
      throw new Error('Expected a bounded context Markdown file.')
    markdown = readFileSync(fd, 'utf8')
  } finally {
    closeSync(fd)
  }
  return { markdown }
}

const snapshotHeader = z
  .object({
    schema: z.literal(1),
    context: knowledgeContextId,
    feature: z.string().nullable(),
    title: z.string().max(160),
    sources: z.array(knowledgeSourceSchema),
    privateInputs: z.array(z.string().regex(/^[0-9a-f]{64}$/)).default([]),
  })
  .strict()

export async function readKnowledgeSnapshot(props: {
  project: ActivityProject
  contextId: string
  featureId?: string
  reindex?: boolean
}) {
  const contextId = knowledgeContextId.parse(props.contextId)
  const bound = readBoundFeature().featureId
  if (bound && (props.featureId !== bound || contextId !== 'feature:' + bound))
    throw new Error('Snapshot is outside this agent’s feature scope.')
  const location = await snapshotLocation({
    project: props.project,
    featureId: props.featureId,
    contextId,
  })
  checkContentDirectory({ root: location.root, path: dirname(location.file) })
  const { markdown } = readBoundedSnapshot({ file: location.file })
  const closing = markdown.indexOf('\n---\n', 4)
  if (!markdown.startsWith('---\n') || closing < 0)
    throw new Error('Snapshot has no knowledge frontmatter.')
  const header = snapshotHeader.parse(
    Object.fromEntries(
      markdown
        .slice(4, closing)
        .split('\n')
        .map((line) => {
          const colon = line.indexOf(': ')
          if (colon < 0) throw new Error('Snapshot frontmatter has an invalid field.')
          return [line.slice(0, colon), JSON.parse(line.slice(colon + 2))]
        }),
    ),
  )
  if (header.context !== contextId || header.feature !== (props.featureId ?? null))
    throw new Error('Snapshot identity does not match its repository location.')
  const path = relative(location.root, location.file).split(sep).join('/')
  const digest = sha256({ text: markdown })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const deletion = database.prepare(`
    SELECT 1 FROM activity_conversation_deletions
    WHERE project_id = ? AND conversation_id = ? AND (feature_scope = ? OR conversation_id LIKE 'external:%')
  `)
  const directDeletion = header.sources.some(
    (source) =>
      source.conversationId &&
      deletion.get(
        props.project.projectId,
        source.conversationId,
        source.conversationFeatureId ?? '',
      ),
  )
  const deletedScopes = header.privateInputs.length
    ? database
        .prepare(`
    SELECT conversation_id, feature_scope FROM activity_conversation_deletions WHERE project_id = ?
  `)
        .all(props.project.projectId)
    : []
  const privateInputs = new Set(header.privateInputs)
  const referencesDeletedSource =
    directDeletion ||
    deletedScopes.some((row) =>
      privateInputs.has(
        sha256({
          text: JSON.stringify([
            row.conversation_id,
            String(row.conversation_id).startsWith('external:') ? '' : row.feature_scope,
          ]),
        }),
      ),
    )
  if (props.reindex)
    database
      .prepare(`
    INSERT INTO knowledge_snapshots VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id, path) DO UPDATE SET digest = excluded.digest, published_at = excluded.published_at
  `)
      .run(
        props.project.projectId,
        path,
        contextId,
        props.featureId ?? null,
        digest,
        new Date().toISOString(),
      )
  return { path, digest, markdown, referencesDeletedSource }
}
