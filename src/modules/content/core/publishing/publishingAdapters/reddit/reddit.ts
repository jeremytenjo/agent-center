import { z } from 'zod'
import { PublishingFailure, type PublishingAdapter } from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'
import { rewriteMarkdownForDestination } from '../../rewriteMarkdownForDestination/rewriteMarkdownForDestination'

const endpoint = 'https://oauth.reddit.com'
/** Reddit rejects API clients without a descriptive User-Agent. */
const userAgent = 'desktop:agent-center-publishing:1.0'
const capabilities = [
  'text',
  'markdown',
  'immediate',
  'verification',
  'update',
  'delete',
  'url',
  'identity',
  'rate-limits',
] as const
const postName = /^t3_[a-z0-9]{1,13}$/
const subredditName = /^(?:\/?r\/)?([A-Za-z0-9][A-Za-z0-9_]{1,20})$/
const TITLE_MAX_LENGTH = 300
const TEXT_MAX_LENGTH = 40_000

/** Reddit answers write calls with HTTP 200 and a list of [code, message, field] errors. */
const jsonErrors = z.array(z.array(z.string().nullable()))
const submitResponse = z.object({
  json: z.object({
    errors: jsonErrors,
    data: z.object({ name: z.string().regex(postName), url: z.url() }).optional(),
  }),
})
const editResponse = z.object({ json: z.object({ errors: jsonErrors }) })
const listing = z.object({
  data: z.object({
    children: z.array(
      z.object({
        data: z.object({
          name: z.string(),
          author: z.string(),
          subreddit: z.string(),
          title: z.string(),
          permalink: z.string().optional(),
        }),
      }),
    ),
  }),
})

export function redditSubreddit(props: { value: unknown }): { subreddit?: string } {
  return {
    subreddit:
      typeof props.value === 'string'
        ? subredditName.exec(props.value.trim())?.[1]
        : undefined,
  }
}

function failOnErrors(props: { errors: (string | null)[][]; action: string }): void {
  const first = props.errors[0]
  if (!first) return
  const [code, message] = first
  throw new PublishingFailure(
    code === 'RATELIMIT' ? 'retryable' : 'rejected',
    `Reddit could not ${props.action}: ${message ?? code ?? 'unknown error'}.`,
  )
}

export function redditAdapter(props: { fetch?: typeof fetch } = {}): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)
  return {
    adapter: {
      contractVersion: 1,
      version: 1,
      id: 'reddit',
      label: 'Reddit',
      oauth: {
        authorizationUrl: 'https://www.reddit.com/api/v1/authorize',
        tokenUrl: 'https://www.reddit.com/api/v1/access_token',
        // submit posts, read to verify them, edit to update and delete them.
        scopes: ['identity', 'submit', 'read', 'edit'],
        // Without a permanent grant Reddit issues no refresh token.
        authorizationParams: { duration: 'permanent' },
        clientAuthentication: 'basic',
        tokenHeaders: headers,
      },
      capabilities: [...capabilities],
      manualUrl: 'https://www.reddit.com/submit',
      options: [
        { id: 'subreddit', label: 'Subreddit (without r/)', type: 'text' },
        {
          id: 'flairId',
          label: 'Post flair ID (if the subreddit requires one)',
          type: 'text',
        },
        { id: 'nsfw', label: 'Mark as NSFW', type: 'boolean' },
        { id: 'spoiler', label: 'Mark as spoiler', type: 'boolean' },
      ],
      // Reddit renders Markdown but has no task lists.
      formatText: (props) =>
        rewriteMarkdownForDestination({
          text: props.text,
          platform: 'Reddit',
          taskListSymbols: true,
        }),
      validate: validateReddit,
      connect: createRedditConnect({ transport }),
      publish: createRedditPublish({ transport }),
      async verify(props) {
        if (!postName.test(props.receipt.id ?? '')) return { verified: false }
        const { response } = await transport.request({
          url: endpoint + '/api/info?id=' + props.receipt.id,
          token: props.token,
          headers,
          allowMissing: true,
        })
        if (!response.ok) return { verified: false }
        const { data } = await transport.parse({ response, schema: listing })
        const post = data.data.children[0]?.data
        return {
          verified:
            post?.name === props.receipt.id && post.author === props.account.username,
        }
      },
      update: createRedditUpdate({ transport }),
      async remove(props) {
        if (!postName.test(props.receipt.id ?? ''))
          throw new PublishingFailure(
            'rejected',
            'This publication has no Reddit post identifier to delete.',
          )
        // Reddit answers 200 for a post that is already deleted, so this is idempotent.
        const { response } = await transport.request({
          url: endpoint + '/api/del',
          token: props.token,
          headers,
          mutation: true,
          allowMissing: true,
          ...form({ id: props.receipt.id! }),
        })
        await response.body?.cancel().catch(() => undefined)
        return { removed: true }
      },
    },
  }
}

const headers = { 'User-Agent': userAgent }
const form = (values: Record<string, string>) => ({
  raw: {
    bytes: Buffer.from(new URLSearchParams(values).toString()),
    contentType: 'application/x-www-form-urlencoded',
  },
})

const validateReddit: NonNullable<PublishingAdapter['validate']> = async (props) => {
  const errors: string[] = []
  const warnings = [
    'Each subreddit has its own rules. Moderators or spam filters can remove the post after it is published.',
  ]
  if (!redditSubreddit({ value: props.payload.options.subreddit }).subreddit)
    errors.push('Enter the subreddit to post in, for example "programming".')
  const title = props.payload.title.trim()
  if (!title) errors.push('Reddit posts need a title.')
  else if ([...title].length > TITLE_MAX_LENGTH)
    errors.push(`Shorten the title to ${TITLE_MAX_LENGTH} characters for Reddit.`)
  if (props.payload.text.length > 1)
    errors.push('Reddit publishes a single post. Remove the thread segments.')
  else if ((props.payload.text[0]?.length ?? 0) > TEXT_MAX_LENGTH)
    errors.push('Shorten the Reddit post to 40,000 characters.')
  if (props.payload.media.length)
    errors.push(
      'Reddit text posts cannot carry attachments here. Deselect the media and link to hosted images instead.',
    )
  const flair = props.payload.options.flairId
  if (typeof flair === 'string' && flair && !/^[\w-]{1,64}$/.test(flair))
    errors.push('The flair ID must be the identifier Reddit shows for the flair.')
  return { errors, warnings }
}

function createRedditConnect({
  transport,
}: {
  transport: ReturnType<typeof publishingTransport>
}): NonNullable<PublishingAdapter['connect']> {
  return async (props) => {
    const { response } = await transport.request({
      url: endpoint + '/api/v1/me',
      token: props.token,
      headers,
    })
    const { data } = await transport.parse({
      response,
      schema: z.object({
        id: z.string().regex(/^[a-z0-9]{1,13}$/),
        name: z.string().regex(/^[\w-]{3,20}$/),
      }),
    })
    return {
      identity: {
        externalId: 't2_' + data.id,
        displayName: 'u/' + data.name,
        username: data.name,
        permissions: [],
        capabilities: [...capabilities],
      },
    }
  }
}

function createRedditPublish({
  transport,
}: {
  transport: ReturnType<typeof publishingTransport>
}): NonNullable<PublishingAdapter['publish']> {
  return async (props) => {
    const { subreddit } = redditSubreddit({ value: props.payload.options.subreddit })
    if (!subreddit)
      throw new PublishingFailure('rejected', 'The approved subreddit is not valid.')
    const flair = props.payload.options.flairId
    const { response } = await transport.request({
      url: endpoint + '/api/submit',
      token: props.token,
      headers,
      mutation: true,
      ...form({
        api_type: 'json',
        kind: 'self',
        sr: subreddit,
        title: props.payload.title.trim(),
        text: props.payload.text[0] ?? '',
        sendreplies: 'true',
        resubmit: 'true',
        nsfw: String(props.payload.options.nsfw === true),
        spoiler: String(props.payload.options.spoiler === true),
        ...(typeof flair === 'string' && flair ? { flair_id: flair } : {}),
      }),
    })
    const { data } = await transport.parse({
      response,
      schema: submitResponse,
      mutation: true,
    })
    failOnErrors({ errors: data.json.errors, action: 'publish the post' })
    if (!data.json.data)
      throw new PublishingFailure(
        'uncertain',
        'Reddit accepted the post without returning its identifier. Check the subreddit before retrying.',
      )
    return {
      receipt: {
        id: data.json.data.name,
        url: data.json.data.url,
        at: new Date().toISOString(),
        verification: 'provider-confirmed',
      },
    }
  }
}

function createRedditUpdate({
  transport,
}: {
  transport: ReturnType<typeof publishingTransport>
}): NonNullable<PublishingAdapter['update']> {
  return async (props) => {
    if (!postName.test(props.receipt.id ?? ''))
      throw new PublishingFailure(
        'rejected',
        'This publication has no Reddit post identifier to edit.',
      )
    if (props.payload.title.trim() !== props.previous.title.trim())
      throw new PublishingFailure(
        'rejected',
        'Reddit cannot change a post title. Keep the published title, or delete the post and publish it again.',
      )
    if (props.payload.options.subreddit !== props.previous.options.subreddit)
      throw new PublishingFailure(
        'rejected',
        'Reddit cannot move a post to another subreddit. Delete it and publish again.',
      )
    const { response } = await transport.request({
      url: endpoint + '/api/editusertext',
      token: props.token,
      headers,
      mutation: true,
      ...form({
        api_type: 'json',
        thing_id: props.receipt.id!,
        text: props.payload.text[0] ?? '',
      }),
    })
    const { data } = await transport.parse({
      response,
      schema: editResponse,
      mutation: true,
    })
    failOnErrors({ errors: data.json.errors, action: 'edit the post' })
    return {
      receipt: { ...props.receipt, at: new Date().toISOString() },
    }
  }
}
