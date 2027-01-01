import { z } from 'zod'
import {
  PublishingFailure,
  type PublishingAdapter,
  type PublishingPayload,
} from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'
import { rewriteMarkdownForDestination } from '../../rewriteMarkdownForDestination/rewriteMarkdownForDestination'

const endpoint = 'https://dev.to/api'
const headers = { Accept: 'application/vnd.forem.api-v1+json' }
const capabilities = [
  'text',
  'markdown',
  'articles',
  'drafts',
  'immediate',
  'verification',
  'update',
  'url',
  'identity',
  'rate-limits',
] as const
const TITLE_MAX_LENGTH = 128
const article = z.object({ id: z.number().int().positive(), url: z.url() })

/** dev.to accepts at most four lowercase alphanumeric tags. */
export function devToTags(props: { value: unknown }): { tags: string[]; valid: boolean } {
  const tags =
    typeof props.value === 'string'
      ? props.value
          .split(/[,\s]+/)
          .map((tag) => tag.trim().replace(/^#/, '').toLowerCase())
          .filter(Boolean)
      : []
  return {
    tags,
    valid: tags.length <= 4 && tags.every((tag) => /^[a-z0-9]{1,30}$/.test(tag)),
  }
}

function articleBody(props: { payload: PublishingPayload }) {
  const options = props.payload.options
  const text = (key: string) =>
    typeof options[key] === 'string' && options[key]
      ? (options[key] as string)
      : undefined
  const rawBody = (props.payload.text[0] ?? '').replace(/^---/, '\n---')
  const videoUrl = text('videoUrl')
  const bodyMarkdown =
    videoUrl && !rawBody.includes(videoUrl)
      ? `${rawBody}\n\n[Watch the video](${videoUrl})`
      : rawBody
  return {
    article: {
      title: props.payload.title.trim(),
      // A leading thematic break would be read as front matter.
      body_markdown: bodyMarkdown,
      published: options.draft !== true,
      tags: devToTags({ value: options.tags }).tags,
      ...(props.payload.description ? { description: props.payload.description } : {}),
      ...(text('canonicalUrl') ? { canonical_url: text('canonicalUrl') } : {}),
      ...(text('series') ? { series: text('series') } : {}),
      ...(text('coverImageUrl') ? { main_image: text('coverImageUrl') } : {}),
    },
  }
}

export function devToAdapter(props: { fetch?: typeof fetch } = {}): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)
  return {
    adapter: {
      contractVersion: 1,
      version: 1,
      id: 'dev-to',
      label: 'DEV (dev.to)',
      capabilities: [...capabilities],
      manualUrl: 'https://dev.to/new',
      options: [
        { id: 'tags', label: 'Tags (up to four, comma separated)', type: 'text' },
        { id: 'canonicalUrl', label: 'Canonical URL', type: 'text' },
        { id: 'series', label: 'Series name', type: 'text' },
        { id: 'coverImageUrl', label: 'Cover image URL', type: 'text' },
        { id: 'videoUrl', label: 'Hosted video URL', type: 'text' },
        { id: 'draft', label: 'Save as a draft on DEV', type: 'boolean' },
      ],
      // DEV renders Markdown, including task lists, but cannot reach repository images.
      formatText: (formatProps) =>
        rewriteMarkdownForDestination({
          text: formatProps.text,
          platform: 'DEV',
          taskListSymbols: false,
        }),
      validate: validateDevTo,
      async connect(connectProps) {
        const { response } = await transport.request({
          url: endpoint + '/users/me',
          token: connectProps.token,
          tokenHeader: 'api-key',
          headers,
        })
        const { data } = await transport.parse({
          response,
          schema: z.object({
            id: z.number().int().positive(),
            username: z.string().min(1).max(64),
            name: z.string().max(240).optional(),
          }),
        })
        return {
          identity: {
            externalId: String(data.id),
            displayName: data.name || data.username,
            username: data.username,
            profileUrl: `https://dev.to/${data.username}`,
            permissions: [],
            capabilities: [...capabilities],
          },
        }
      },
      async publish(publishProps) {
        const { response } = await transport.request({
          url: endpoint + '/articles',
          token: publishProps.token,
          tokenHeader: 'api-key',
          headers,
          mutation: true,
          body: articleBody({ payload: publishProps.payload }),
        })
        const { data } = await transport.parse({
          response,
          schema: article,
          mutation: true,
        })
        return {
          receipt: {
            id: String(data.id),
            url: data.url,
            at: new Date().toISOString(),
            verification: 'provider-confirmed',
            draft: publishProps.payload.options.draft === true,
          },
        }
      },
      async verify(verifyProps) {
        if (!/^\d{1,18}$/.test(verifyProps.receipt.id ?? '')) return { verified: false }
        // Drafts are only visible in the author's own article list.
        const { response } = await transport.request({
          url: endpoint + '/articles/me/all?per_page=1000',
          token: verifyProps.token,
          tokenHeader: 'api-key',
          headers,
        })
        const { data } = await transport.parse({
          response,
          schema: z.array(z.object({ id: z.number() }).loose()),
        })
        return {
          verified: data.some((item) => String(item.id) === verifyProps.receipt.id),
        }
      },
      async update(updateProps) {
        if (!/^\d{1,18}$/.test(updateProps.receipt.id ?? ''))
          throw new PublishingFailure(
            'rejected',
            'This publication has no DEV article identifier to edit.',
          )
        const { response } = await transport.request({
          url: endpoint + '/articles/' + updateProps.receipt.id,
          token: updateProps.token,
          tokenHeader: 'api-key',
          headers,
          method: 'PUT',
          mutation: true,
          body: articleBody({ payload: updateProps.payload }),
        })
        const { data } = await transport.parse({
          response,
          schema: article,
          mutation: true,
        })
        return {
          receipt: {
            ...updateProps.receipt,
            url: data.url,
            at: new Date().toISOString(),
            draft: updateProps.payload.options.draft === true,
          },
        }
      },
    },
  }
}

const validateDevTo: NonNullable<PublishingAdapter['validate']> = async (
  validateProps,
) => {
  const errors: string[] = []
  const title = validateProps.payload.title.trim()
  if (!title) errors.push('DEV articles need a title.')
  else if ([...title].length > TITLE_MAX_LENGTH)
    errors.push(`Shorten the title to ${TITLE_MAX_LENGTH} characters for DEV.`)
  if (validateProps.payload.text.length > 1)
    errors.push('DEV publishes a single article. Remove the thread segments.')
  if (!validateProps.payload.text[0]?.trim()) errors.push('The article needs a body.')
  if (!devToTags({ value: validateProps.payload.options.tags }).valid)
    errors.push('Use at most four DEV tags made of lowercase letters and numbers.')
  ;(['canonicalUrl', 'coverImageUrl', 'videoUrl'] as const).forEach((key) => {
    const value = validateProps.payload.options[key]
    if (typeof value === 'string' && value && !/^https:\/\/\S+$/.test(value))
      errors.push(
        `The ${
          key === 'canonicalUrl'
            ? 'canonical'
            : key === 'coverImageUrl'
              ? 'cover image'
              : 'video'
        } URL must start with https://.`,
      )
  })
  if (validateProps.payload.media.length)
    errors.push(
      'DEV cannot receive attachments through its API. Deselect the media and link to hosted images instead.',
    )
  const warnings =
    validateProps.payload.options.draft === true
      ? ['The article is saved as an unpublished draft on DEV.']
      : ['The article is published publicly on DEV.']
  return { errors, warnings }
}
