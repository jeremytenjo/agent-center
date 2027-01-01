import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type { ActivityProject } from '../../../../../../../core/activity/projectActivity/projectActivity'
import type { loadContent } from '../../../../content/contentIndex/contentIndex'
import { isVideoName } from '../../../postVideo/postVideo'
import type { PortfolioSite } from '../../../portfolioSite/portfolioSite'
import {
  slugify,
  writeWebsiteDocument,
} from '../../../publishingAdapters/mdxWebsite/utils/websiteDocument'

const execFileAsync = promisify(execFile)

type ContentEntry = Awaited<ReturnType<typeof loadContent>>['entry']

/** Chooses the portfolio collection and type matching this post. */
function chooseCollection(props: { site: PortfolioSite; postType: string }) {
  const exact = props.site.collections.find((item) => item.types.includes(props.postType))
  if (exact) return { collection: exact, type: props.postType }
  const preferred = ['changelog', 'update', 'article']
  const fallback =
    preferred
      .map((candidate) =>
        props.site.collections.find((item) => item.types.includes(candidate)),
      )
      .find(Boolean) ?? props.site.collections[0]!
  const type =
    preferred.find((candidate) => fallback.types.includes(candidate)) ??
    fallback.types[0]!
  return { collection: fallback, type }
}

/** Removes local video embed lines from markdown so the portfolio uses featuredMedia instead. */
function stripLocalVideoLines(props: { body: string }): { body: string } {
  const lines = props.body.split('\n').filter((line) => {
    const trimmed = line.trim()
    const match = /^!\[[^\]]*\]\(([^)]+)\)$/.exec(trimmed)
    if (!match) return true
    const target = match[1]!.trim()
    return /^https?:\/\//i.test(target) || !isVideoName(target)
  })
  return {
    body: lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  }
}

/** Uploads a video to Cloudflare R2 via wrangler when configured in publishing.json. */
async function uploadVideoToR2(props: {
  site: PortfolioSite
  videoPath: string
  videoName: string
}): Promise<{ url?: string }> {
  const { r2Bucket, videoBaseUrl } = props.site.media ?? {}
  if (!r2Bucket || !videoBaseUrl) return {}
  const bytes = await readFile(props.videoPath)
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  const safeName = basename(props.videoName).replace(/[^a-zA-Z0-9._-]/g, '-')
  const key = `${hash}-${safeName}`
  const base = videoBaseUrl.replace(/\/+$/, '')
  const publicUrl = `${base}/${key}`
  // Skip upload if this content-addressed key already exists remotely.
  const head = await fetch(publicUrl, { method: 'HEAD' }).catch(() => undefined)
  if (head?.ok) return { url: publicUrl }
  await execFileAsync(
    'npx',
    [
      'wrangler',
      'r2',
      'object',
      'put',
      `${r2Bucket}/${key}`,
      '--file',
      props.videoPath,
      '--content-type',
      'video/mp4',
      '--remote',
    ],
    { cwd: props.site.path, timeout: 120_000 },
  )
  return { url: publicUrl }
}

/**
 * Writes one post's MDX document (and optional R2 video / poster) into the
 * portfolio repository without committing yet, so multiple due posts can be
 * committed and pushed in a single batch.
 */
export async function preparePortfolioPost(props: {
  project: ActivityProject
  site: PortfolioSite
  entry: ContentEntry
  now: Date
}): Promise<{
  slug: string
  url: string
  videoUrl?: string
  writtenPaths: string[]
}> {
  const { project, site, entry, now } = props
  const { collection, type } = chooseCollection({
    site,
    postType: entry.metadata.type,
  })
  const folderSlug = basename(entry.path)
  const slug = slugify(folderSlug || entry.metadata.title)
  const writtenPaths: string[] = []
  const video = entry.metadata.media.find((item) => isVideoName(item.path))
  let videoUrl: string | undefined
  if (video) {
    const absVideo = join(project.repositoryRoot, entry.path, video.path)
    const uploaded = await uploadVideoToR2({
      site,
      videoPath: absVideo,
      videoName: video.path,
    })
    videoUrl = uploaded.url
  }
  const { body } = stripLocalVideoLines({ body: entry.body })
  const publishedAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z')
  const relMdx = join(site.contentRoot!, collection.id, slug, 'index.mdx')
  const absMdx = join(site.path, relMdx)
  const document = writeWebsiteDocument({
    data: {
      schemaVersion: 1,
      id: entry.metadata.id,
      slug,
      title: entry.metadata.title.trim(),
      description: entry.metadata.description?.trim() || entry.metadata.title.trim(),
      type,
      status: 'published',
      publishedAt,
      ...(site.author ? { author: site.author } : {}),
      ...(entry.metadata.tags.length ? { tags: entry.metadata.tags } : {}),
      ...(videoUrl
        ? {
            featuredMedia: {
              type: 'video',
              src: videoUrl,
              alt: video?.alt || entry.metadata.title.trim(),
            },
          }
        : {}),
    },
    body,
  })
  await mkdir(dirname(absMdx), { recursive: true })
  await writeFile(absMdx, document, 'utf8')
  writtenPaths.push(relMdx)
  const route = collection.route.replace(/\/+$/, '')
  const url = `${site.siteUrl}${route}/${slug}`
  return { slug, url, videoUrl, writtenPaths }
}
