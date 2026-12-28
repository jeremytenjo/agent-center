import { z } from 'zod'
import {
  type Stats,
  readdirSync,
  mkdirSync,
  renameSync,
  rmSync,
  lstatSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

import { contentMutationSchema } from '../../../contentMutationSchemas/contentMutationSchemas'
import {
  type ContentCategory,
  contentIdSchema,
} from '../../../../../../../../schemas/content.schema'
import {
  contentError,
  replaceContentFile,
  readContentFile,
} from '../../../utils/contentFiles'
import { ERROR_CODES } from '../../../../../../../../core/errors/AgentCenterError'
import { checkContentDirectory } from '../../../../checkContentDirectory/checkContentDirectory'
import {
  validateMetadata,
  writeMarkdown,
  markdownMedia,
  mediaFormat,
  renameMarkdownMedia,
  digestContent,
  markdownLimit,
  mediaLimit,
} from '../../../utils/contentMarkdown'
import {
  type ContentLayout,
  type ContentCandidate,
  ownerPath,
  loadContentDirectory,
  inspectContentFiles,
} from '../../../contentRepository'

type Request = z.output<typeof contentMutationSchema>
type ContentDocument = NonNullable<ReturnType<typeof loadContentDirectory>['document']>

export function contentOwner(props: {
  layout: ContentLayout
  featureId?: string
  category: ContentCategory
}): string {
  return ownerPath(props).path
}

/** Refuses a destination that exists under any letter case. */
export function assertAvailable(path: string): void {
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

export function createOwnerDirectory(props: { layout: ContentLayout; path: string }) {
  return checkContentDirectory({
    root: props.layout.root,
    path: props.path,
    create: true,
  })
}

/** Creates an entry folder with its index.md, named from its slug or title. */
export function createContentEntry(props: {
  layout: ContentLayout
  request: Extract<Request, { action: 'create' }>
  createId?: string
  now: string
}) {
  const { request, now } = props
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
  const categoryPath = contentOwner({ layout: props.layout, ...request })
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
  createOwnerDirectory({ layout: props.layout, path: categoryPath })
  assertAvailable(path)
  const temporary = join(categoryPath, '.ac-create-' + randomUUID())
  mkdirSync(temporary)
  try {
    replaceContentFile({
      path: join(temporary, 'index.md'),
      bytes: markdown,
      check: () => assertAvailable(path),
    })
    renameSync(temporary, path)
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
  return { id, entry: { path, featureId: request.featureId, category: request.category } }
}

/**
 * The entry's next metadata and body. Editing an approved entry sends it back
 * to review; archive and restore change only its status.
 */
export function nextContentState(props: {
  request: Request
  document: ContentDocument
  now: string
}) {
  const { request, document } = props
  const next: Record<string, unknown> = { ...document.metadata, updatedAt: props.now }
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
            key !== 'schedule' &&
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
  return { next, body }
}

/**
 * The media a remove or rename changes: the file it removes, the name it adds,
 * and the body and media list that follow. Unchanged when a rename keeps its name.
 */
export function planMediaChange(props: {
  request: Extract<Request, { action: 'remove-media' | 'rename-media' }>
  entry: ContentCandidate
  document: ContentDocument
  assets: Set<string>
  next: Record<string, unknown>
  body: string
}) {
  const { request, entry, assets } = props
  if (!assets.has(request.name))
    contentError({
      message: 'Media file was not found.',
      code: ERROR_CODES.selectionNotFound,
    })
  const removed = request.name
  const originalAsset = lstatSync(join(entry.path, removed))
  assets.delete(removed)
  let added: string | undefined
  let body = props.body
  if (request.action === 'rename-media' && request.to !== request.name) {
    if (
      !mediaFormat({ name: request.to }).supported ||
      request.name.split('.').at(-1)?.toLowerCase() !==
        request.to.split('.').at(-1)?.toLowerCase()
    )
      contentError({ message: 'Use a supported name with the original file extension.' })
    added = request.to
    assertAvailable(join(entry.path, added))
    assets.add(added)
    body = renameMarkdownMedia({ body, from: removed, to: added }).body
  } else if (request.action === 'rename-media') {
    return { unchanged: true as const }
  }
  props.next.media = props.document.metadata.media.flatMap((item) =>
    item.path !== removed ? [item] : added ? [{ ...item, path: added }] : [],
  )
  return { unchanged: false as const, removed, added, originalAsset, body }
}

/**
 * Stages a renamed file, then replaces index.md. With a staged file the write
 * checks that nothing else changed in the folder while it was copied.
 */
export function writeContentChange(props: {
  layout: ContentLayout
  entry: ContentCandidate
  document: ContentDocument
  markdown: string
  added?: string
  removed?: string
  check: () => void
}) {
  const { layout, entry, added, removed, check } = props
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
        assertAvailable(target)
      },
    })
  }
  const staged = added ? inspectContentFiles({ layout, entry }).stamp : undefined
  replaceContentFile({
    path: join(entry.path, 'index.md'),
    bytes: props.markdown,
    check: () => {
      if (!staged) {
        check()
        return
      }
      const scan = inspectContentFiles({ layout, entry })
      const { fingerprint } = digestContent({
        bytes: readContentFile({
          path: join(entry.path, 'index.md'),
          limit: markdownLimit,
        }).bytes,
      })
      if (scan.stamp !== staged || fingerprint !== props.document.fingerprint)
        contentError({
          message: 'Content changed while saving. Reload and retry.',
          code: ERROR_CODES.conflict,
        })
    },
  })
}

/** Deletes the media file a change replaced, keeping it when it changed meanwhile. */
export function removeReplacedAsset(props: {
  layout: ContentLayout
  entry: ContentCandidate
  removed: string
  originalAsset: Stats
}) {
  const { entry, originalAsset } = props
  checkContentDirectory({ root: props.layout.root, path: entry.path })
  const path = join(entry.path, props.removed)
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
