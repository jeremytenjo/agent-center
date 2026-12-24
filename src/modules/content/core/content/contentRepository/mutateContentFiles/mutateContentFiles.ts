import { z } from 'zod'
import { contentMutationSchema } from '../contentMutationSchemas/contentMutationSchemas'
import { type Stats, renameSync, rmSync } from 'node:fs'
import { join, sep } from 'node:path'
import { contentError, replaceContentFile } from '../utils/contentFiles'
import { ERROR_CODES } from '../../../../../../core/errors/AgentCenterError'
import { randomUUID } from 'node:crypto'
import {
  validateMetadata,
  writeMarkdown,
  markdownMedia,
  mediaFormat,
  mediaLimit,
  checkMediaBytes,
} from '../utils/contentMarkdown'
import {
  type ContentLayout,
  type ContentCandidate,
  loadContentDirectory,
} from '../contentRepository'
import {
  assertAvailable,
  contentOwner,
  createContentEntry,
  createOwnerDirectory,
  nextContentState,
  planMediaChange,
  removeReplacedAsset,
  writeContentChange,
} from './utils/contentMutationSteps/contentMutationSteps'

export function mutateContentFiles(props: {
  layout: ContentLayout
  request: z.output<typeof contentMutationSchema>
  entry?: ContentCandidate
  attachment?: Buffer
  createId?: string
}) {
  const { request, layout } = props
  const now = new Date().toISOString()
  if (request.action === 'create')
    return createContentEntry({ layout, request, createId: props.createId, now })

  const entry = props.entry
  if (!entry)
    contentError({
      message: 'Content entry was not found.',
      code: ERROR_CODES.selectionNotFound,
    })
  const check = () => {
    const current = loadContentDirectory({ layout, entry })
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
    const categoryPath = contentOwner({ layout, featureId, category: entry.category })
    const path = join(categoryPath, slug)
    if (path !== entry.path) {
      createOwnerDirectory({ layout, path: categoryPath })
      assertAvailable(path)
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
    assertAvailable(path)
    replaceContentFile({
      path,
      bytes: props.attachment,
      exclusive: true,
      check: () => {
        check()
        assertAvailable(path)
      },
    })
    return { id: request.id, entry }
  }

  const state = nextContentState({ request, document, now })
  const next = state.next
  let body = state.body
  let added: string | undefined
  let removed: string | undefined
  let originalAsset: Stats | undefined
  const assets = new Set(current.media.map((asset) => asset.name))
  if (request.action === 'remove-media' || request.action === 'rename-media') {
    const change = planMediaChange({ request, entry, document, assets, next, body })
    if (change.unchanged) return { id: request.id, entry }
    ;({ removed, added, originalAsset, body } = change)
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
  writeContentChange({ layout, entry, document, markdown, added, removed, check })
  if (removed && originalAsset)
    removeReplacedAsset({ layout, entry, removed, originalAsset })
  return { id: request.id, entry }
}
