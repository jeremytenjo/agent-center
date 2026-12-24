import type {
  MdxWebsiteRepository,
  File,
} from '../mdxWebsiteRepository/mdxWebsiteRepository'
import {
  type PublishingPayload,
  type PublishingMediaInput,
  type PublicationReceipt,
  PublishingFailure,
} from '../../publishingAdapters'
import {
  prepareWebsiteEntry,
  readWebsiteDocument,
  writeWebsiteDocument,
} from '../utils/websiteDocument'
import { assertWebsiteReferences, websiteMedia } from './utils/websiteMedia/websiteMedia'
import { markdownToWebsiteMdx } from '../utils/markdownToWebsiteMdx'

/** Writes an entry's MDX file and images to the website repository in one commit. */
export async function writeMdxEntry(
  repo: MdxWebsiteRepository,
  props: {
    token: string
    target: string
    payload: PublishingPayload
    media: PublishingMediaInput[]
    previousUrl?: string
  },
): Promise<{ receipt: PublicationReceipt }> {
  const { readFile, readManifest, readSearchIndex, commit, locate, documentPath } = repo
  const { payload, token, target } = props
  const { manifest } = await readManifest({ token, target })
  const prepared = prepareWebsiteEntry({ payload })
  if (prepared.errors.length)
    throw new PublishingFailure('rejected', prepared.errors.join(' '))
  const { entry } = prepared
  const collection = Object.entries(manifest.collections).find(([, value]) =>
    value.types.includes(entry.type),
  )?.[0]
  if (!collection)
    throw new PublishingFailure(
      'rejected',
      `The website has no "${entry.type}" content type. Use one of: ${Object.values(
        manifest.collections,
      )
        .flatMap((value) => value.types)
        .join(', ')}.`,
    )

  const { mediaFiles, sources } = await websiteMedia({
    repo,
    token,
    target,
    manifest,
    payload,
    media: props.media,
  })
  const converted = markdownToWebsiteMdx({
    markdown: payload.text.join('\n\n'),
    media: sources,
  })
  if (converted.errors.length)
    throw new PublishingFailure('rejected', converted.errors.join(' '))
  await assertWebsiteReferences({ repo, token, target, manifest, entry })

  const { records } = await readSearchIndex(manifest)
  const url = `${manifest.siteUrl}${manifest.collections[collection]!.route}/${entry.slug}`
  const indexed = records?.find((record) => record.id === payload.contentId)
  const previous =
    locate(manifest, props.previousUrl) ??
    locate(manifest, indexed ? manifest.siteUrl + indexed.path : undefined)
  if (previous && previous.collection !== collection)
    throw new PublishingFailure(
      'rejected',
      'This entry is already published in another section of the website. Keep its type, or unpublish it first.',
    )

  const path = documentPath(manifest, collection, entry.slug)
  const existing = await readFile({ token, target, path, ref: manifest.branch })
  const current = existing ? readWebsiteDocument(existing.text) : undefined
  if (existing && current?.data.id !== payload.contentId)
    throw new PublishingFailure(
      'rejected',
      `The website already has a different entry at ${url}. Choose another slug.`,
    )
  const moved = previous && previous.slug !== entry.slug ? previous : undefined
  const old = moved
    ? await readFile({
        token,
        target,
        path: documentPath(manifest, moved.collection, moved.slug),
        ref: manifest.branch,
      })
    : undefined
  const oldDocument = old ? readWebsiteDocument(old.text) : undefined
  const base = current ?? oldDocument
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const publishedAt =
    typeof base?.data.publishedAt === 'string' || base?.data.publishedAt instanceof Date
      ? new Date(base.data.publishedAt as string).toISOString().replace(/\.\d{3}Z$/, 'Z')
      : now
  const redirectFrom = [
    ...new Set([
      ...((base?.data.redirectFrom as string[] | undefined) ?? []),
      ...(moved ? [moved.slug] : []),
    ]),
  ].filter((slug) => slug !== entry.slug)
  const related = (payload.entry?.relatedPosts ?? []).filter(
    (id) => id !== payload.contentId && records?.some((record) => record.id === id),
  )
  const thumbnail = entry.thumbnail
    ? { src: sources[entry.thumbnail.name], alt: entry.thumbnail.alt }
    : undefined

  const document = writeWebsiteDocument({
    data: {
      schemaVersion: 1,
      id: payload.contentId,
      slug: entry.slug,
      title: payload.title.trim(),
      description: payload.description?.trim(),
      type: entry.type,
      category: entry.category,
      status: 'published',
      publishedAt,
      updatedAt: base ? now : undefined,
      author: manifest.author,
      projects: entry.projects,
      plugins: entry.plugins,
      tags: entry.tags,
      thumbnail,
      related,
      redirectFrom,
    },
    body: converted.mdx,
  })
  // Keep the existing file when only the timestamp would change, so retries are no-ops.
  const unchanged =
    current &&
    writeWebsiteDocument({
      data: { ...current.data, updatedAt: undefined },
      body: current.body,
    }) ===
      writeWebsiteDocument({
        data: { ...readWebsiteDocument(document)!.data, updatedAt: undefined },
        body: converted.mdx,
      })
  const files: File[] = [
    ...(unchanged ? [] : [{ path, bytes: Buffer.from(document, 'utf8') }]),
    ...mediaFiles,
    ...(moved && old
      ? [{ path: documentPath(manifest, moved.collection, moved.slug), bytes: null }]
      : []),
  ]
  const result = await commit({
    token,
    target,
    branch: manifest.branch,
    files,
    message: `content: ${base ? 'update' : 'publish'} "${payload.title.trim()}"\n\nAgent-Center-Content: ${payload.contentId}\nAgent-Center-Revision: ${payload.revision}`,
  })
  return {
    receipt: {
      id: result.sha,
      url,
      at: now,
      verification: 'provider-confirmed',
    },
  }
}
