import { z } from 'zod'
import { contentMutationSchema } from '../contentMutationSchemas/contentMutationSchemas'
import {
  type ContentCategory,
  contentIdSchema,
} from '../../../../../../schemas/content.schema'
import {
  readdirSync,
  mkdirSync,
  renameSync,
  rmSync,
  lstatSync,
  unlinkSync,
} from 'node:fs'
import { join, sep } from 'node:path'
import { contentError, replaceContentFile, readContentFile } from '../utils/contentFiles'
import { ERROR_CODES } from '../../../../../../core/errors/AgentCenterError'
import { checkContentDirectory } from '../../checkContentDirectory/checkContentDirectory'
import { randomUUID } from 'node:crypto'
import {
  validateMetadata,
  writeMarkdown,
  markdownMedia,
  mediaFormat,
  mediaLimit,
  checkMediaBytes,
  renameMarkdownMedia,
  digestContent,
  markdownLimit,
} from '../utils/contentMarkdown'
import {
  type ContentLayout,
  type ContentCandidate,
  ownerPath,
  loadContentDirectory,
  inspectContentFiles,
} from '../contentRepository'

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
