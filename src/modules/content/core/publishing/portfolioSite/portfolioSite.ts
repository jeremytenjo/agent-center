import { readFile, stat } from 'node:fs/promises'
import { isAbsolute, join, normalize } from 'node:path'
import { z } from 'zod'
import { PublishingFailure } from '../publishingAdapters/publishingAdapters'

/** The publishing destination id of a linked portfolio website repository. */
export const PORTFOLIO_DESTINATION = 'portfolio'

/** The part of a website's `publishing.json` Agent Center reads to link it. */
const portfolioManifestSchema = z.object({
  siteUrl: z.url({ protocol: /^https?$/ }),
  branch: z.string().min(1).max(200).optional(),
  contentRoot: z.string().min(1).max(200).optional(),
  collections: z
    .record(
      z.string(),
      z.object({ route: z.string().max(200), types: z.array(z.string()).max(40) }),
    )
    .optional(),
})

export type PortfolioSite = {
  /** Absolute path of the website repository on this machine. */
  path: string
  siteUrl: string
  branch?: string
  contentRoot?: string
  collections: { id: string; route: string; types: string[] }[]
}

/**
 * Reads a local website repository that publishes through a `publishing.json`
 * manifest at its root, such as a portfolio site. Only the manifest is read.
 */
export async function readPortfolioSite(props: {
  path: string
}): Promise<{ site: PortfolioSite }> {
  if (!isAbsolute(props.path))
    throw new PublishingFailure(
      'rejected',
      'Choose the portfolio folder by its full path.',
    )
  const path = normalize(props.path).replace(/\/+$/, '') || '/'
  const folder = await stat(path).catch(() => undefined)
  if (!folder?.isDirectory())
    throw new PublishingFailure('rejected', 'The portfolio folder does not exist.')
  const raw = await readFile(join(path, 'publishing.json'), 'utf8').catch(() => undefined)
  if (raw === undefined)
    throw new PublishingFailure(
      'rejected',
      'The portfolio folder needs a publishing.json at its root that describes where posts go.',
    )
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw new PublishingFailure(
      'rejected',
      'The portfolio publishing.json is not valid JSON.',
    )
  }
  const parsed = portfolioManifestSchema.safeParse(json)
  if (!parsed.success)
    throw new PublishingFailure(
      'rejected',
      'The portfolio publishing.json needs a siteUrl, and collections with a route and types.',
    )
  const manifest = parsed.data
  return {
    site: {
      path,
      siteUrl: manifest.siteUrl,
      ...(manifest.branch ? { branch: manifest.branch } : {}),
      ...(manifest.contentRoot ? { contentRoot: manifest.contentRoot } : {}),
      collections: Object.entries(manifest.collections ?? {}).map(([id, value]) => ({
        id,
        route: value.route,
        types: value.types,
      })),
    },
  }
}
