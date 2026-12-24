import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  HQ_RESERVED_FOLDERS,
  hqPageIdSchema,
  type HqPage,
  type HqPageSummary,
} from '../../../../schemas/hq.schema'
import { resolveHqDirectory } from '../hqDirectory/hqDirectory'
import { containedHqPath, hqNotFound, writeFileAtomically } from '../hqFiles/hqFiles'
import { hqPageTitle, parseHqPage, serializeHqPage } from '../hqFrontMatter/hqFrontMatter'
import { readHqIndex, updateHqIndex } from '../hqIndex/hqIndex'
import { migrateProjectNotes } from '../migrateProjectNotes/migrateProjectNotes'

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/
const MAX_DEPTH = 8

function assertPageId(props: { id: string }): void {
  if (!hqPageIdSchema.safeParse(props.id).success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Use a page id of slugs joined by "/", such as roadmap/q1.',
    })
}

const revisionOf = (source: string): string =>
  createHash('sha256').update(source).digest('hex').slice(0, 16)

/** The slug a new page gets from its title. */
export function hqSlug(props: { title: string }): { slug: string } {
  const slug = props.title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
  return { slug: slug || 'page' }
}

/** Resolves HQ for a project, moving the old notes file in on first use. */
async function openHq(props: { root: string }) {
  const hq = await resolveHqDirectory({ root: props.root })
  await migrateProjectNotes({ root: hq.root, hqDirectory: hq.absolute })
  return hq
}

async function pageFile(props: { hqDirectory: string; id: string }) {
  assertPageId({ id: props.id })
  return containedHqPath({
    hqDirectory: props.hqDirectory,
    relativePath: `${props.id}.md`,
  })
}

async function listFolder(props: {
  hqDirectory: string
  folder: string
  order: Record<string, string[]>
  depth: number
}): Promise<HqPageSummary[]> {
  if (props.depth > MAX_DEPTH) return []
  const absolute = props.folder
    ? join(props.hqDirectory, props.folder)
    : props.hqDirectory
  const items = await readdir(absolute, { withFileTypes: true }).catch(() => [])
  const names = new Set<string>()
  const hasFile = new Set<string>()
  const hasDir = new Set<string>()
  items.forEach((item) => {
    if (item.isSymbolicLink()) return
    const name =
      item.isFile() && item.name.endsWith('.md') ? item.name.slice(0, -3) : item.name
    if (!SLUG.test(name)) return
    if (!item.isFile() && !item.isDirectory()) return
    if (item.isFile() && !item.name.endsWith('.md')) return
    if (!props.folder && (HQ_RESERVED_FOLDERS as readonly string[]).includes(name)) return
    names.add(name)
    if (item.isFile()) hasFile.add(name)
    if (item.isDirectory()) hasDir.add(name)
  })
  const pages = await Promise.all(
    [...names].map(async (name): Promise<HqPageSummary> => {
      const id = props.folder ? `${props.folder}/${name}` : name
      const isFolder = hasDir.has(name) && !hasFile.has(name)
      const source = hasFile.has(name)
        ? await readFile(join(props.hqDirectory, `${id}.md`), 'utf8').catch(() => '')
        : ''
      const { frontMatter, body } = parseHqPage({ source })
      return {
        id,
        title: hqPageTitle({ frontMatter, body, id }).title,
        ...(frontMatter.icon ? { icon: frontMatter.icon } : {}),
        ...(isFolder ? { isFolder: true } : {}),
        ...(frontMatter.important === true ? { important: true } : {}),
        children: await listFolder({ ...props, folder: id, depth: props.depth + 1 }),
      }
    }),
  )
  const order = props.order[props.folder] ?? []
  const rank = (page: HqPageSummary): number => {
    const index = order.indexOf(page.id.split('/').pop() ?? '')
    return index === -1 ? Number.MAX_SAFE_INTEGER : index
  }
  return pages.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title))
}

/** The page tree, without the journal and HQ's other reserved folders. */
export async function listHqPages(props: { root: string }): Promise<{
  directory: string
  pages: HqPageSummary[]
}> {
  const hq = await openHq(props)
  const { index } = await readHqIndex({ hqDirectory: hq.absolute })
  return {
    directory: hq.relative,
    pages: await listFolder({
      hqDirectory: hq.absolute,
      folder: '',
      order: index.order,
      depth: 1,
    }),
  }
}

/** Reads one page; a folder of sub-pages without its own file reads as empty. */
export async function readHqPage(props: { root: string; id: string }): Promise<{
  page: HqPage
}> {
  const hq = await openHq(props)
  const { absolute } = await pageFile({ hqDirectory: hq.absolute, id: props.id })
  const source = await readFile(absolute, 'utf8').catch(
    async (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      const folder = await stat(absolute.slice(0, -3)).catch(() => null)
      if (folder?.isDirectory()) return ''
      return hqNotFound({ what: `The page ${props.id}` })
    },
  )
  const { frontMatter, body } = parseHqPage({ source })
  return {
    page: {
      id: props.id,
      file: `${hq.relative}/${props.id}.md`,
      title: hqPageTitle({ frontMatter, body, id: props.id }).title,
      ...(frontMatter.icon ? { icon: frontMatter.icon } : {}),
      ...(frontMatter.kind ? { kind: frontMatter.kind } : {}),
      ...(frontMatter.date ? { date: frontMatter.date } : {}),
      ...(frontMatter.job ? { job: frontMatter.job } : {}),
      body,
      revision: revisionOf(source),
    },
  }
}

/**
 * Saves a page's title, icon and body, keeping its other front matter. A save
 * started from an older revision is refused, so two editors never overwrite
 * each other silently.
 */
export async function saveHqPage(props: {
  root: string
  id: string
  title: string
  icon?: string
  body: string
  revision?: string
}): Promise<{ page: HqPage }> {
  const hq = await openHq(props)
  const { absolute } = await pageFile({ hqDirectory: hq.absolute, id: props.id })
  const previous = await readFile(absolute, 'utf8').catch(() => null)
  if (props.revision && previous !== null && revisionOf(previous) !== props.revision)
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: 'This page changed since you opened it. Reload it to see the new version.',
    })
  const { frontMatter } = parseHqPage({ source: previous ?? '' })
  const { source } = serializeHqPage({
    frontMatter: { ...frontMatter, title: props.title, icon: props.icon || undefined },
    body: props.body,
  })
  await writeFileAtomically({ file: absolute, content: source })
  return readHqPage({ root: props.root, id: props.id })
}

async function pickAvailableName(props: {
  hqDirectory: string
  parentId?: string
  title: string
  reservedSuffix: string
}): Promise<{ id: string; name: string }> {
  if (props.parentId) {
    assertPageId({ id: props.parentId })
    if (props.parentId.split('/').length >= MAX_DEPTH)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: `Pages nest at most ${MAX_DEPTH} levels deep.`,
      })
  }
  const { slug } = hqSlug({ title: props.title })
  const base =
    !props.parentId && (HQ_RESERVED_FOLDERS as readonly string[]).includes(slug)
      ? `${slug}-${props.reservedSuffix}`
      : slug
  const taken = async (name: string): Promise<boolean> => {
    const id = props.parentId ? `${props.parentId}/${name}` : name
    const { absolute } = await pageFile({ hqDirectory: props.hqDirectory, id })
    const [file, folder] = await Promise.all([
      stat(absolute).catch(() => null),
      stat(absolute.slice(0, -3)).catch(() => null),
    ])
    return Boolean(file || folder)
  }
  const candidates = Array.from({ length: 50 }, (_, index) =>
    index === 0 ? base : `${base}-${index + 1}`,
  )
  const checks = await Promise.all(candidates.map((name) => taken(name)))
  const name = candidates[checks.indexOf(false)]
  if (!name)
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: 'Too many pages share that title.',
    })
  return { id: props.parentId ? `${props.parentId}/${name}` : name, name }
}

/** Creates a page under a parent (or at the top), named from its title. */
export async function createHqPage(props: {
  root: string
  parentId?: string
  title: string
  body?: string
}): Promise<{ page: HqPage }> {
  const hq = await openHq(props)
  const { id, name } = await pickAvailableName({
    hqDirectory: hq.absolute,
    parentId: props.parentId,
    title: props.title,
    reservedSuffix: 'page',
  })
  const { absolute } = await pageFile({ hqDirectory: hq.absolute, id })
  const { source } = serializeHqPage({
    frontMatter: { title: props.title },
    body: props.body ?? '',
  })
  await writeFileAtomically({ file: absolute, content: source })
  const parentKey = props.parentId ?? ''
  await updateHqIndex({
    hqDirectory: hq.absolute,
    update: (index) => ({
      ...index,
      order: index.order[parentKey]
        ? { ...index.order, [parentKey]: [...index.order[parentKey]!, name] }
        : index.order,
    }),
  })
  return readHqPage({ root: props.root, id })
}

/** Creates an empty folder under a parent (or at the top), named from its title. */
export async function createHqFolder(props: {
  root: string
  parentId?: string
  title: string
}): Promise<{ folder: HqPageSummary }> {
  const hq = await openHq(props)
  const { id, name } = await pickAvailableName({
    hqDirectory: hq.absolute,
    parentId: props.parentId,
    title: props.title,
    reservedSuffix: 'folder',
  })
  const { absolute } = await containedHqPath({
    hqDirectory: hq.absolute,
    relativePath: id,
  })
  await mkdir(absolute, { recursive: true })
  const parentKey = props.parentId ?? ''
  await updateHqIndex({
    hqDirectory: hq.absolute,
    update: (index) => ({
      ...index,
      order: index.order[parentKey]
        ? { ...index.order, [parentKey]: [...index.order[parentKey]!, name] }
        : index.order,
    }),
  })
  return {
    folder: {
      id,
      title: hqPageTitle({ frontMatter: {}, body: '', id }).title,
      isFolder: true,
      children: [],
    },
  }
}

/**
 * Marks a page important, or clears the mark, keeping its title, body and other
 * front matter. Only a page file can be marked, not a folder.
 */
export async function setHqPageImportant(props: {
  root: string
  id: string
  important: boolean
}): Promise<{ page: HqPage }> {
  const hq = await openHq(props)
  const { absolute } = await pageFile({ hqDirectory: hq.absolute, id: props.id })
  const source = await readFile(absolute, 'utf8').catch(() =>
    hqNotFound({ what: `The page ${props.id}` }),
  )
  const { frontMatter, body } = parseHqPage({ source })
  const { source: next } = serializeHqPage({
    frontMatter: { ...frontMatter, important: props.important || undefined },
    body,
  })
  if (next !== source) await writeFileAtomically({ file: absolute, content: next })
  return readHqPage({ root: props.root, id: props.id })
}

/**
 * Renames a page (updating its front matter title) or a folder (renaming its
 * directory and updating stored sibling orders).
 */
export async function renameHqPage(props: {
  root: string
  id: string
  title: string
}): Promise<{ id: string; title: string }> {
  const hq = await openHq(props)
  const { absolute } = await pageFile({ hqDirectory: hq.absolute, id: props.id })
  const source = await readFile(absolute, 'utf8').catch(() => null)
  if (source !== null) {
    const { frontMatter, body } = parseHqPage({ source })
    const { source: next } = serializeHqPage({
      frontMatter: { ...frontMatter, title: props.title },
      body,
    })
    if (next !== source) await writeFileAtomically({ file: absolute, content: next })
    return { id: props.id, title: props.title }
  }
  const folder = absolute.slice(0, -3)
  const info = await stat(folder).catch(() => null)
  if (!info?.isDirectory()) hqNotFound({ what: `The page ${props.id}` })
  const topLevel = !props.id.includes('/')
  if (topLevel && (HQ_RESERVED_FOLDERS as readonly string[]).includes(props.id))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'This HQ folder cannot be renamed.',
    })
  const parentId = topLevel ? '' : props.id.slice(0, props.id.lastIndexOf('/'))
  const oldName = props.id.split('/').pop() ?? props.id
  const { slug } = hqSlug({ title: props.title })
  const desired =
    topLevel && (HQ_RESERVED_FOLDERS as readonly string[]).includes(slug)
      ? `${slug}-folder`
      : slug
  if (desired === oldName)
    return {
      id: props.id,
      title: hqPageTitle({ frontMatter: {}, body: '', id: props.id }).title,
    }
  const { id: nextId, name: nextName } = await pickAvailableName({
    hqDirectory: hq.absolute,
    parentId: parentId || undefined,
    title: props.title,
    reservedSuffix: 'folder',
  })
  const { absolute: nextFolder } = await containedHqPath({
    hqDirectory: hq.absolute,
    relativePath: nextId,
  })
  await rename(folder, nextFolder)
  await updateHqIndex({
    hqDirectory: hq.absolute,
    update: (index) => {
      const order: Record<string, string[]> = {}
      for (const [key, list] of Object.entries(index.order)) {
        const nextKey =
          key === props.id || key.startsWith(`${props.id}/`)
            ? `${nextId}${key.slice(props.id.length)}`
            : key
        order[nextKey] =
          key === parentId
            ? list.map((item) => (item === oldName ? nextName : item))
            : list
      }
      return { ...index, order }
    },
  })
  return {
    id: nextId,
    title: hqPageTitle({ frontMatter: {}, body: '', id: nextId }).title,
  }
}

/** Deletes a page with all its sub-pages. */
export async function deleteHqPage(props: { root: string; id: string }): Promise<{
  deleted: string
}> {
  const hq = await openHq(props)
  const { absolute } = await pageFile({ hqDirectory: hq.absolute, id: props.id })
  const folder = absolute.slice(0, -3)
  const [file, children] = await Promise.all([
    stat(absolute).catch(() => null),
    stat(folder).catch(() => null),
  ])
  if (!file && !children) hqNotFound({ what: `The page ${props.id}` })
  // A top-level reserved folder (journal, charts…) is never removed as a page.
  const topLevel = !props.id.includes('/')
  const removable =
    children?.isDirectory() &&
    !(topLevel && (HQ_RESERVED_FOLDERS as readonly string[]).includes(props.id))
  await Promise.all([
    file ? rm(absolute) : Promise.resolve(),
    removable ? rm(folder, { recursive: true }) : Promise.resolve(),
  ])
  const parentKey = props.id.includes('/')
    ? props.id.slice(0, props.id.lastIndexOf('/'))
    : ''
  const name = props.id.split('/').pop() ?? ''
  await updateHqIndex({
    hqDirectory: hq.absolute,
    update: (index) => {
      const order = { ...index.order }
      if (order[parentKey])
        order[parentKey] = order[parentKey]!.filter((item) => item !== name)
      delete order[props.id]
      return { ...index, order }
    },
  })
  return { deleted: props.id }
}

/** Stores the order of sibling pages; all ids must share one parent. */
export async function orderHqPages(props: { root: string; order: string[] }): Promise<{
  order: string[]
}> {
  const hq = await openHq(props)
  props.order.forEach((id) => assertPageId({ id }))
  const parents = new Set(
    props.order.map((id) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '')),
  )
  if (parents.size > 1)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Reorder pages that share one parent.',
    })
  const parentKey = [...parents][0] ?? ''
  const names = props.order.map((id) => id.split('/').pop() ?? id)
  await updateHqIndex({
    hqDirectory: hq.absolute,
    update: (index) => ({ ...index, order: { ...index.order, [parentKey]: names } }),
  })
  return { order: props.order }
}
