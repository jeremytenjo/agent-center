import { parse, stringify } from 'yaml'
import { z } from 'zod'
import type { PublishingMedia, PublishingPayload } from '../../publishingAdapters'

const kebab = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const relativePath = z
  .string()
  .max(200)
  .regex(/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)*$/)
  .refine((value) => !value.split('/').includes('..'))

/**
 * The `publishing.json` manifest at the root of a website repository. It says
 * where content goes and how its pages are addressed; the website's own build
 * validates everything this adapter writes.
 */
export const websiteManifestSchema = z.object({
  schemaVersion: z.literal(1),
  siteUrl: z
    .url({ protocol: /^https$/ })
    .max(200)
    .transform((value) => value.replace(/\/$/, '')),
  branch: z
    .string()
    .max(200)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/),
  contentRoot: relativePath,
  author: z.string().regex(kebab).max(120),
  collections: z.record(
    z.string().regex(kebab).max(60),
    z.object({
      route: z
        .string()
        .regex(/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/)
        .max(100),
      types: z.array(z.string().regex(kebab).max(60)).min(1).max(20),
    }),
  ),
  media: z.object({
    directory: relativePath,
    publicPath: z
      .string()
      .regex(/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/)
      .max(200),
    maxImageBytes: z.number().int().positive(),
    imageExtensions: z.array(z.string().regex(/^\.[a-z0-9]+$/)).min(1),
  }),
  searchIndex: z
    .string()
    .regex(/^\/[a-zA-Z0-9._/-]+$/)
    .max(200),
})
export type WebsiteManifest = z.infer<typeof websiteManifestSchema>

export const websiteOptions = [
  { id: 'slug', label: 'URL slug (defaults to the title)', type: 'text' },
  {
    id: 'type',
    label: 'Website type, such as article, tutorial, update or changelog',
    type: 'text',
  },
  { id: 'category', label: 'Website category, such as web-development', type: 'text' },
  {
    id: 'tags',
    label: 'Tags, comma separated (defaults to the entry tags)',
    type: 'text',
  },
  { id: 'projects', label: 'Website project ids, comma separated', type: 'text' },
  { id: 'plugins', label: 'Website plugin ids, comma separated', type: 'text' },
  {
    id: 'thumbnail',
    label: 'Attachment to use as the listing image (defaults to the first image)',
    type: 'text',
  },
] as const

/** Types the website contract (schemaVersion 1) defines; the manifest has the final say. */
const knownTypes = [
  'article',
  'tutorial',
  'experiment',
  'update',
  'changelog',
  'announcement',
]
const videoExtensions = /\.(mp4|webm|mov|m4v|mkv|avi)$/i

export function slugify(value: string, max = 120) {
  const slug = value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (slug.length <= max) return slug
  const cut = slug.slice(0, max + 1)
  return cut.slice(0, cut.lastIndexOf('-') > 0 ? cut.lastIndexOf('-') : max)
}

const list = (value: unknown) =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : undefined

/** A media file name made safe for a site-relative URL, prefixed with its content hash. */
export function publishedMediaName(media: PublishingMedia) {
  const dot = media.name.lastIndexOf('.')
  const base = slugify(dot > 0 ? media.name.slice(0, dot) : media.name, 80) || 'media'
  const extension = dot > 0 ? media.name.slice(dot).toLowerCase() : ''
  return `${media.fingerprint.slice(0, 12)}-${base}${extension}`
}

export type WebsiteEntry = {
  slug: string
  type: string
  category: string
  tags: string[]
  projects: string[]
  plugins: string[]
  thumbnail?: PublishingMedia
}

/**
 * Checks everything that can be checked without the website repository and
 * resolves the options into the entry's website fields.
 */
export function prepareWebsiteEntry(props: { payload: PublishingPayload }): {
  entry: WebsiteEntry
  errors: string[]
  warnings: string[]
} {
  const { payload } = props
  const errors: string[] = []
  const warnings: string[] = []
  const options = payload.options
  const slug =
    typeof options.slug === 'string' && options.slug.trim()
      ? options.slug.trim()
      : slugify(payload.title)
  if (!kebab.test(slug) || slug.length > 120)
    errors.push(
      'The URL slug must be lowercase words separated by hyphens (at most 120 characters).',
    )
  const metadataType = payload.entry?.type
  const type =
    typeof options.type === 'string' && options.type.trim()
      ? options.type.trim()
      : metadataType && knownTypes.includes(metadataType)
        ? metadataType
        : 'article'
  if (!kebab.test(type))
    errors.push('The website type must be lowercase, such as "article".')
  const category = typeof options.category === 'string' ? options.category.trim() : ''
  if (!category)
    errors.push('Enter the website category for this post, such as "web-development".')
  else if (!kebab.test(category) || category.length > 60)
    errors.push('The website category must be lowercase words separated by hyphens.')

  const tags = [
    ...new Set(
      (list(options.tags) ?? payload.entry?.tags ?? []).map((tag) => slugify(tag, 60)),
    ),
  ].filter(Boolean)
  if (tags.length > 20) errors.push('Use at most 20 tags on the website.')
  const ids = (name: 'projects' | 'plugins') => {
    const values = [...new Set(list(options[name]) ?? [])]
    values
      .filter((value) => !kebab.test(value))
      .forEach((value) =>
        errors.push(`"${value}" is not a website ${name.slice(0, -1)} id.`),
      )
    if (values.length > 20) errors.push(`Use at most 20 ${name}.`)
    return values
  }
  const projects = ids('projects')
  const plugins = ids('plugins')

  if (payload.title.trim().length > 200)
    errors.push('The website allows titles up to 200 characters.')
  const description = payload.description?.trim() ?? ''
  if (!description)
    errors.push(
      'Add a description. The website uses it in listings, search results and feeds.',
    )
  else if (description.length > 400)
    errors.push('The website allows descriptions up to 400 characters.')
  if (payload.text.length !== 1)
    errors.push('The website publishes one document, not a thread.')

  payload.media.forEach((media) => {
    if (videoExtensions.test(media.name))
      errors.push(
        `Videos are not committed to the website repository. Upload "${media.name}" to media storage and link it instead.`,
      )
    else if (!media.alt?.trim())
      errors.push(`Add alternative text to "${media.name}" before publishing it.`)
  })
  const images = payload.media.filter((media) => !videoExtensions.test(media.name))
  const requested = typeof options.thumbnail === 'string' ? options.thumbnail.trim() : ''
  const thumbnail = requested
    ? images.find((media) => media.name === requested)
    : images[0]
  if (requested && !thumbnail)
    errors.push(
      `The listing image "${requested}" is not one of the selected attachments.`,
    )

  return {
    entry: { slug, type, category, tags, projects, plugins, thumbnail },
    errors,
    warnings,
  }
}

export function readWebsiteDocument(text: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!match) return undefined
  try {
    const data = parse(match[1]!) as Record<string, unknown> | null
    return data && typeof data === 'object'
      ? { data, body: text.slice(match[0].length) }
      : undefined
  } catch {
    return undefined
  }
}

export function writeWebsiteDocument(props: {
  data: Record<string, unknown>
  body: string
}) {
  const data = Object.fromEntries(
    Object.entries(props.data).filter(
      ([, value]) => value !== undefined && !(Array.isArray(value) && !value.length),
    ),
  )
  return `---\n${stringify(data, { lineWidth: 0 })}---\n\n${props.body.trim()}\n`
}
