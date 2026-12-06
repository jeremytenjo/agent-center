import {
  lstatSync,
  readdirSync,
  renameSync,
  mkdirSync,
  rmSync,
  unlinkSync,
} from 'node:fs'
import { join, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  contentCategorySchema,
  contentFieldsSchema,
  contentIdSchema,
  editorialStatusSchema,
  mediaNameSchema,
  type ContentCategory,
  type ContentDiagnostic,
} from '../../../../../schemas/content.schema'
import { featureIdSchema } from '../../../../../schemas/ids'
import { enforceFeatureScope } from '../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import { checkContentDirectory } from '../checkContentDirectory/checkContentDirectory'
import { contentError, readContentFile, replaceContentFile } from './utils/contentFiles'
import {
  checkMediaBytes,
  digestContent,
  markdownLimit,
  markdownMedia,
  mediaFormat,
  mediaLimit,
  mediaWarning,
  readMarkdown,
  renameMarkdownMedia,
  validateMetadata,
  writeMarkdown,
} from './utils/contentMarkdown'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

const entryNameSchema = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,179}$/)
  .and(mediaNameSchema)
export const contentEditFieldsSchema = contentFieldsSchema
  .extend({
    status: contentFieldsSchema.shape.status.unwrap(),
    tags: contentFieldsSchema.shape.tags.unwrap(),
    audience: contentFieldsSchema.shape.audience.unwrap(),
    destinations: contentFieldsSchema.shape.destinations.unwrap(),
    contexts: contentFieldsSchema.shape.contexts.unwrap(),
    knowledgeRecords: contentFieldsSchema.shape.knowledgeRecords.unwrap(),
    conversations: contentFieldsSchema.shape.conversations.unwrap(),
    revisions: contentFieldsSchema.shape.revisions.unwrap(),
    features: contentFieldsSchema.shape.features.unwrap(),
    relatedPosts: contentFieldsSchema.shape.relatedPosts.unwrap(),
    media: contentFieldsSchema.shape.media.unwrap(),
    publications: contentFieldsSchema.shape.publications.unwrap(),
    description: contentFieldsSchema.shape.description.nullable(),
    writingProfile: contentFieldsSchema.shape.writingProfile.nullable(),
    writingProfileVersion: contentFieldsSchema.shape.writingProfileVersion.nullable(),
    contentStrategy: contentFieldsSchema.shape.contentStrategy.nullable(),
    contentStrategyVersion: contentFieldsSchema.shape.contentStrategyVersion.nullable(),
    release: contentFieldsSchema.shape.release.nullable(),
  })
  .partial()
const editToken = z.string().regex(/^[a-f0-9]{64}$/)
const existing = { id: contentIdSchema, expected: editToken }
export const contentMutationSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'),
    category: contentCategorySchema,
    featureId: featureIdSchema.optional(),
    fields: contentFieldsSchema,
    body: z.string().max(markdownLimit).default(''),
    slug: entryNameSchema.optional(),
  }),
  z.strictObject({
    action: z.literal('update'),
    ...existing,
    fields: contentEditFieldsSchema.optional(),
    body: z.string().max(markdownLimit).optional(),
  }),
  z.strictObject({ action: z.literal('rename'), ...existing, slug: entryNameSchema }),
  z.strictObject({ action: z.literal('archive'), ...existing }),
  z.strictObject({
    action: z.literal('restore'),
    ...existing,
    status: editorialStatusSchema.exclude(['archived']).default('draft'),
  }),
  z.strictObject({
    action: z.literal('reassociate'),
    ...existing,
    featureId: featureIdSchema.nullable(),
  }),
  z.strictObject({ action: z.literal('remove'), ...existing, confirm: z.literal(true) }),
  z.strictObject({ action: z.literal('attach'), ...existing, name: mediaNameSchema }),
  z.strictObject({
    action: z.literal('rename-media'),
    ...existing,
    name: mediaNameSchema,
    to: mediaNameSchema,
  }),
  z.strictObject({
    action: z.literal('remove-media'),
    ...existing,
    name: mediaNameSchema,
    confirm: z.literal(true),
  }),
])
export type ContentMutation = z.input<typeof contentMutationSchema>
export type ContentLayout = Awaited<ReturnType<typeof resolveFeaturesRoot>>
export type ContentCandidate = {
  path: string
  featureId?: string
  category: ContentCategory
}
type ContentMedia = { name: string; size: number; lfsPointer: boolean }
const categories = contentCategorySchema.options

export function contentPath(props: { root: string; path: string }) {
  return { path: relative(props.root, props.path).split(sep).join('/') }
}

function ownerPath(props: {
  layout: ContentLayout
  featureId?: string
  category: ContentCategory
}) {
  if (props.featureId) {
    enforceFeatureScope({ featureId: props.featureId })
    const owner = join(props.layout.featuresRoot, featureIdSchema.parse(props.featureId))
    if (
      !checkContentDirectory({ root: props.layout.root, path: owner }).exists ||
      !['feature.ts', 'index.ts'].some((name) =>
        lstatSync(join(owner, name), { throwIfNoEntry: false })?.isFile(),
      )
    )
      contentError({
        message: `Feature "${props.featureId}" needs an existing feature.ts or index.ts.`,
        code: ERROR_CODES.featureNotFound,
      })
    return { path: join(owner, 'content', props.category) }
  }
  if (readBoundFeature().featureId)
    contentError({
      message: 'Use the bound feature as content owner.',
      code: ERROR_CODES.featureScope,
    })
  return { path: join(props.layout.root, 'content', props.category) }
}

export function discoverContent(props: { layout: ContentLayout; featureId?: string }) {
  const entries: ContentCandidate[] = []
  const diagnostics: ContentDiagnostic[] = []
  const report = (path: string, error: unknown) =>
    diagnostics.push({
      path: contentPath({ root: props.layout.root, path }).path,
      message: error instanceof Error ? error.message : 'Could not read content.',
      severity: 'error',
    })
  const bound = readBoundFeature().featureId
  const featureId = props.featureId ?? bound
  const scan = (id?: string) =>
    categories.forEach((category) => {
      let path = props.layout.featuresRoot
      try {
        path = ownerPath({ layout: props.layout, featureId: id, category }).path
        if (!checkContentDirectory({ root: props.layout.root, path }).exists) return
        readdirSync(path, { withFileTypes: true }).forEach((entry) => {
          if (entry.name === '.DS_Store' || entry.name === '.gitkeep') return
          if (/^\.ac-(?:create|remove)-[0-9a-f-]{36}$/.test(entry.name)) {
            report(
              join(path, entry.name),
              new Error(
                'An interrupted content operation left this directory. Inspect its files before removing or recovering it.',
              ),
            )
            return
          }
          if (!entry.isDirectory() || !entryNameSchema.safeParse(entry.name).success) {
            report(
              join(path, entry.name),
              new Error(
                'Use an entry directory with a portable name containing index.md.',
              ),
            )
            return
          }
          entries.push({ path: join(path, entry.name), featureId: id, category })
        })
      } catch (error) {
        report(path, error)
      }
    })
  if (featureId) scan(featureId)
  else {
    scan()
    try {
      if (
        checkContentDirectory({
          root: props.layout.root,
          path: props.layout.featuresRoot,
        }).exists
      )
        readdirSync(props.layout.featuresRoot, { withFileTypes: true }).forEach(
          (entry) => {
            if (!featureIdSchema.safeParse(entry.name).success) return
            const path = join(props.layout.featuresRoot, entry.name)
            if (entry.isSymbolicLink()) {
              report(path, new Error('Feature content requires a real directory.'))
              return
            }
            if (
              entry.isDirectory() &&
              ['feature.ts', 'index.ts'].some((name) =>
                lstatSync(join(path, name), { throwIfNoEntry: false })?.isFile(),
              )
            )
              scan(entry.name)
          },
        )
    } catch (error) {
      report(props.layout.featuresRoot, error)
    }
  }
  return { entries, diagnostics }
}

export function inspectContentFiles(props: {
  layout: ContentLayout
  entry: ContentCandidate
}) {
  const path = props.entry.path
  checkContentDirectory({ root: props.layout.root, path })
  const files = readdirSync(path)
    .sort()
    .filter((name) => name !== '.DS_Store')
    .map((name) => ({ name, info: lstatSync(join(path, name), { bigint: true }) }))
  const stamp = digestContent({
    bytes: JSON.stringify(
      files
        .filter(({ name }) => !/^\.ac-write-[0-9a-f-]{36}$/.test(name))
        .map(({ name, info }) => [
          name,
          ...[
            info.dev,
            info.ino,
            info.mode,
            info.nlink,
            info.size,
            info.mtimeNs,
            info.ctimeNs,
          ].map(String),
        ]),
    ),
  }).fingerprint
  return { files, stamp }
}

export function loadContentDirectory(props: {
  layout: ContentLayout
  entry: ContentCandidate
  inspection?: ReturnType<typeof inspectContentFiles>
}) {
  const path = contentPath({ root: props.layout.root, path: props.entry.path }).path
  const inspection = props.inspection ?? inspectContentFiles(props)
  const diagnostics: ContentDiagnostic[] = []
  const media: ContentMedia[] = []
  const report = (
    name: string,
    message: string,
    severity: ContentDiagnostic['severity'] = 'error',
  ) => diagnostics.push({ path: path + '/' + name, message, severity })
  inspection.files.forEach(({ name, info }) => {
    if (name === 'index.md') return
    if (/^\.ac-write-[0-9a-f-]{36}$/.test(name)) {
      report(
        name,
        'An interrupted write may have left this staging file. Inspect it before recovering or removing it.',
        'warning',
      )
      return
    }
    if (!info.isFile() || info.nlink !== 1n || !mediaFormat({ name }).supported) {
      report(name, 'Use a supported, colocated regular media file without hard links.')
      return
    }
    const size = Number(info.size)
    const file = join(props.entry.path, name)
    let pointerSize: number | undefined
    if (size <= mediaLimit) {
      const { bytes } = readContentFile({ path: file, limit: mediaLimit, prefix: 1024 })
      const match =
        size < 1024
          ? /^version https:\/\/git-lfs.github.com\/spec\/v1\r?\noid sha256:[a-f0-9]{64}\r?\nsize (\d+)\s*$/.exec(
              bytes.toString('utf8'),
            )
          : null
      if (match && Number.isSafeInteger(Number(match[1]))) pointerSize = Number(match[1])
      else {
        try {
          checkMediaBytes({ name, bytes })
        } catch (error) {
          report(name, error instanceof Error ? error.message : 'Invalid file signature.')
        }
      }
    }
    media.push({ name, size: pointerSize ?? size, lfsPointer: pointerSize !== undefined })
    if (!pointerSize && size > mediaLimit)
      report(
        name,
        'File exceeds 100 MiB. Use a smaller asset or materialize large media through an existing Git LFS workflow.',
      )
    else if ((pointerSize ?? size) >= mediaWarning)
      report(
        name,
        'Large media can grow Git history. Check the repository’s Git LFS tracking and hosting limits before committing.',
        'warning',
      )
  })
  let document: ReturnType<typeof readMarkdown> | undefined
  try {
    const { bytes } = readContentFile({
      path: join(props.entry.path, 'index.md'),
      limit: markdownLimit,
    })
    document = readMarkdown({ bytes, category: props.entry.category })
    const { references, issues } = markdownMedia({ body: document.body })
    issues.forEach((issue) => report('index.md', issue))
    const names = new Set(media.map((item) => item.name))
    const referenced = new Set([
      ...references.map((item) => item.name),
      ...document.metadata.media.map((item) => item.path),
    ])
    media
      .filter((item) => !referenced.has(item.name))
      .forEach((item) =>
        report(
          item.name,
          'Unreferenced attachment. It may have been imported without a reference or left by an interrupted rename. Review before removing it.',
          'warning',
        ),
      )
    referenced.forEach((name) => {
      if (!names.has(name))
        report(
          'index.md',
          `Referenced media "${name}" is missing or unsafe. Add the file or correct the reference.`,
        )
    })
  } catch (error) {
    report(
      'index.md',
      error instanceof Error ? error.message : 'Could not read index.md.',
    )
  }
  const token =
    document &&
    digestContent({
      bytes: JSON.stringify([document.fingerprint, inspection.stamp, path]),
    }).fingerprint
  return { path, document, media, diagnostics, token }
}

export function mutateContentFiles(props: {
  layout: ContentLayout
  request: z.output<typeof contentMutationSchema>
  entry?: ContentCandidate
  attachment?: Buffer
  createId?: string
}) {
  const request = props.request
  const now = new Date().toISOString()
  const owner = (args: { featureId?: string; category: ContentCategory }) =>
    ownerPath({
      layout: props.layout,
      featureId: args.featureId,
      category: args.category,
    }).path
  const available = (path: string) => {
    if (
      readdirSync(join(path, '..')).some(
        (name) => join(path, '..', name).toLowerCase() === path.toLowerCase(),
      )
    )
      contentError({
        message: 'Destination already exists. Choose a different name.',
        code: ERROR_CODES.conflict,
      })
  }
  const createOwner = (path: string) =>
    checkContentDirectory({ root: props.layout.root, path, create: true })
  if (request.action === 'create') {
    const id = props.createId ? contentIdSchema.parse(props.createId) : randomUUID()
    const slug =
      request.slug ??
      now.slice(0, 10) +
        '-' +
        (request.fields.title
          .toLowerCase()
          .normalize('NFKD')
          .replace(/[^a-z0-9]+/g, '-')
          .slice(0, 110)
          .replace(/^-|-$/g, '') || 'entry')
    const categoryPath = owner(request)
    const path = join(categoryPath, slug)
    const metadata = validateMetadata({
      value: { ...request.fields, id, schemaVersion: 1, createdAt: now, updatedAt: now },
      category: request.category,
    }).metadata
    const { markdown } = writeMarkdown({ metadata, body: request.body })
    const { references, issues } = markdownMedia({ body: request.body })
    if (references.length || issues.length || metadata.media.length)
      contentError({
        message:
          'Create the entry and attach its media before adding local media references.',
      })
    createOwner(categoryPath)
    available(path)
    const temporary = join(categoryPath, '.ac-create-' + randomUUID())
    mkdirSync(temporary)
    try {
      replaceContentFile({
        path: join(temporary, 'index.md'),
        bytes: markdown,
        check: () => available(path),
      })
      renameSync(temporary, path)
    } finally {
      rmSync(temporary, { recursive: true, force: true })
    }
    return {
      id,
      entry: { path, featureId: request.featureId, category: request.category },
    }
  }

  const entry = props.entry
  if (!entry)
    contentError({
      message: 'Content entry was not found.',
      code: ERROR_CODES.selectionNotFound,
    })
  const check = () => {
    const current = loadContentDirectory({ layout: props.layout, entry })
    if (
      !current.document ||
      current.document.metadata.id !== request.id ||
      current.token !== request.expected
    )
      contentError({
        message:
          'Content changed since it was loaded. Reload the entry and retry with the current token.',
        code: ERROR_CODES.conflict,
      })
    return { ...current, document: current.document }
  }
  const current = check()
  const document = current.document
  if (request.action === 'rename' || request.action === 'reassociate') {
    const featureId =
      request.action === 'reassociate'
        ? (request.featureId ?? undefined)
        : entry.featureId
    const slug =
      request.action === 'rename' ? request.slug : entry.path.split(sep).at(-1)!
    const categoryPath = owner({ featureId, category: entry.category })
    const path = join(categoryPath, slug)
    if (path !== entry.path) {
      createOwner(categoryPath)
      available(path)
      check()
      renameSync(entry.path, path)
    }
    return { id: request.id, entry: { path, featureId, category: entry.category } }
  }
  if (request.action === 'remove') {
    if (
      current.diagnostics.some(
        (item) => item.path !== current.path + '/index.md' && item.severity === 'error',
      )
    )
      contentError({
        message:
          'Review and remove unsupported files manually before deleting this entry.',
      })
    const removed = join(entry.path, '..', '.ac-remove-' + randomUUID())
    check()
    renameSync(entry.path, removed)
    rmSync(removed, { recursive: true })
    return { id: request.id }
  }
  if (request.action === 'attach') {
    if (
      !props.attachment ||
      !mediaFormat({ name: request.name }).supported ||
      props.attachment.length > mediaLimit
    )
      contentError({ message: 'Supply a supported media file of at most 100 MiB.' })
    checkMediaBytes({ name: request.name, bytes: props.attachment })
    const path = join(entry.path, request.name)
    available(path)
    replaceContentFile({
      path,
      bytes: props.attachment,
      exclusive: true,
      check: () => {
        check()
        available(path)
      },
    })
    return { id: request.id, entry }
  }

  const next: Record<string, unknown> = { ...document.metadata, updatedAt: now }
  let body = document.body
  if (request.action === 'update') {
    Object.entries(request.fields ?? {}).forEach(([key, value]) => {
      if (value === null) delete next[key]
      else next[key] = value
    })
    body = request.body ?? body
    if (
      document.metadata.status === 'approved' &&
      request.fields?.status === undefined &&
      (body !== document.body ||
        Object.entries(request.fields ?? {}).some(
          ([key, value]) =>
            key !== 'publications' &&
            JSON.stringify(value ?? undefined) !==
              JSON.stringify(document.metadata[key as keyof typeof document.metadata]),
        ))
    )
      next.status = 'in-review'
  }
  if (
    document.metadata.status === 'approved' &&
    ['attach', 'rename-media', 'remove-media', 'reassociate'].includes(request.action)
  )
    next.status = 'in-review'
  if (request.action === 'archive') next.status = 'archived'
  if (request.action === 'restore') {
    if (document.metadata.status !== 'archived')
      contentError({
        message: 'Only archived entries can be restored.',
        code: ERROR_CODES.invalidTransition,
      })
    next.status = request.status
  }
  let added: string | undefined
  let removed: string | undefined
  const assets = new Set(current.media.map((asset) => asset.name))
  let originalAsset: ReturnType<typeof lstatSync> | undefined
  if (request.action === 'remove-media' || request.action === 'rename-media') {
    if (!assets.has(request.name))
      contentError({
        message: 'Media file was not found.',
        code: ERROR_CODES.selectionNotFound,
      })
    removed = request.name
    originalAsset = lstatSync(join(entry.path, removed))
    assets.delete(removed)
    if (request.action === 'rename-media' && request.to !== request.name) {
      if (
        !mediaFormat({ name: request.to }).supported ||
        request.name.split('.').at(-1)?.toLowerCase() !==
          request.to.split('.').at(-1)?.toLowerCase()
      )
        contentError({
          message: 'Use a supported name with the original file extension.',
        })
      added = request.to
      available(join(entry.path, added))
      assets.add(added)
      body = renameMarkdownMedia({ body, from: removed, to: added }).body
    } else if (request.action === 'rename-media') {
      return { id: request.id, entry }
    }
    next.media = document.metadata.media.flatMap((item) =>
      item.path !== removed ? [item] : added ? [{ ...item, path: added }] : [],
    )
  }
  const { metadata } = validateMetadata({ value: next, category: entry.category })
  const { references, issues } = markdownMedia({ body })
  const missing = [
    ...references.map((item) => item.name),
    ...metadata.media.map((item) => item.path),
  ].filter((name) => !assets.has(name))
  if (issues.length || missing.length)
    contentError({
      message:
        issues[0] ??
        `Referenced media "${missing[0]}" would be missing. Update Markdown references before removing media.`,
    })
  const { markdown } = writeMarkdown({ previous: document, metadata, body })
  check()
  // Stage the new name before replacing Markdown. An interrupted rename can leave
  // an unreferenced file, while the references in either Markdown revision stay valid.
  if (added && removed) {
    const source = join(entry.path, removed)
    const target = join(entry.path, added)
    const bytes = readContentFile({ path: source, limit: mediaLimit }).bytes
    replaceContentFile({
      path: target,
      bytes,
      exclusive: true,
      check: () => {
        check()
        available(target)
      },
    })
  }
  const staged = added
    ? inspectContentFiles({ layout: props.layout, entry }).stamp
    : undefined
  replaceContentFile({
    path: join(entry.path, 'index.md'),
    bytes: markdown,
    check: () => {
      if (!staged) {
        check()
        return
      }
      const scan = inspectContentFiles({ layout: props.layout, entry })
      const { fingerprint } = digestContent({
        bytes: readContentFile({
          path: join(entry.path, 'index.md'),
          limit: markdownLimit,
        }).bytes,
      })
      if (scan.stamp !== staged || fingerprint !== document.fingerprint)
        contentError({
          message: 'Content changed while saving. Reload and retry.',
          code: ERROR_CODES.conflict,
        })
    },
  })
  if (removed && originalAsset) {
    checkContentDirectory({ root: props.layout.root, path: entry.path })
    const path = join(entry.path, removed)
    const asset = lstatSync(path, { throwIfNoEntry: false })
    if (
      asset &&
      (asset.ino !== originalAsset.ino ||
        asset.dev !== originalAsset.dev ||
        asset.mtimeMs !== originalAsset.mtimeMs ||
        asset.ctimeMs !== originalAsset.ctimeMs)
    )
      contentError({
        message:
          'Markdown was saved. The original asset changed during the edit and was kept. Reload the entry to review it.',
        code: ERROR_CODES.conflict,
      })
    if (asset) unlinkSync(path)
  }
  return { id: request.id, entry }
}
