import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  PublishingFailure,
  type PublishingAccount,
  type PublishingAdapter,
} from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'
import { formatPlainTextThread } from '../../formatPlainTextThread/formatPlainTextThread'
import { uploadBlueskyVideo } from './utils/uploadBlueskyVideo/uploadBlueskyVideo'

/** The bsky.social entryway signs in accounts hosted by Bluesky and routes them to their server. */
const entryway = 'https://bsky.social'
const capabilities = [
  'text',
  'images',
  'video',
  'multiple-media',
  'threads',
  'immediate',
  'verification',
  'delete',
  'url',
  'identity',
  'rate-limits',
] as const
export const BLUESKY_MAX_LENGTH = 300
const IMAGE_MAX_BYTES = 1_000_000
const VIDEO_MAX_BYTES = 100_000_000
const collection = 'app.bsky.feed.post'
const did = /^did:(plc:[a-z2-7]{24}|web:[a-z0-9.-]{1,253})$/
const postUri =
  /^at:\/\/(did:[a-z]+:[a-zA-Z0-9.:-]+)\/app\.bsky\.feed\.post\/([a-zA-Z0-9._~:-]{1,512})$/
const imageType = /\.(jpe?g|png|webp|gif)$/i
const videoType = /\.(mp4|mov|webm|m4v)$/i
const session = z.object({
  did: z.string().regex(did),
  handle: z.string().min(3).max(253),
  accessJwt: z.string().min(16),
  didDoc: z
    .object({
      service: z
        .array(z.object({ id: z.string(), serviceEndpoint: z.string() }))
        .optional(),
    })
    .optional(),
})
const strongRef = z.object({ uri: z.string().regex(postUri), cid: z.string().min(8) })

/** Bluesky limits posts to 300 graphemes (user-perceived characters). */
export function blueskyTextLength(props: { text: string }): { length: number } {
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })
  return { length: [...segmenter.segment(props.text)].length }
}

type Facet = {
  index: { byteStart: number; byteEnd: number }
  features: ({ $type: string; uri: string } | { $type: string; tag: string })[]
}

/**
 * Links and hashtags only become clickable when the post describes them as
 * facets with UTF-8 byte offsets.
 */
export function blueskyFacets(props: { text: string }): { facets: Facet[] } {
  const bytes = (index: number) => Buffer.byteLength(props.text.slice(0, index))
  const facets: Facet[] = []
  ;[...props.text.matchAll(/https?:\/\/[^\s<>]+/g)].forEach((match) => {
    const uri = match[0].replace(/[.,!?:;)\]'"]+$/, '')
    facets.push({
      index: { byteStart: bytes(match.index), byteEnd: bytes(match.index + uri.length) },
      features: [{ $type: 'app.bsky.richtext.facet#link', uri }],
    })
  })
  ;[...props.text.matchAll(/(^|\s)#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)].forEach(
    (match) => {
      const start = match.index + match[1]!.length
      const tag = match[2]!.slice(0, 64)
      facets.push({
        index: { byteStart: bytes(start), byteEnd: bytes(start + 1 + tag.length) },
        features: [{ $type: 'app.bsky.richtext.facet#tag', tag }],
      })
    },
  )
  return { facets }
}

export function blueskyAdapter(props: { fetch?: typeof fetch; pollMs?: number } = {}): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)
  const { signIn, accountSession, getPost } = createBlueskySession({ transport })
  return {
    adapter: {
      contractVersion: 1,
      version: 1,
      id: 'bluesky',
      label: 'Bluesky',
      capabilities: [...capabilities],
      manualUrl: 'https://bsky.app/',
      accountTarget:
        'Bluesky handle, for example you.bsky.social (store an app password in Keychain)',
      accountTargetScope: 'any',
      formatText: (formatProps) =>
        formatPlainTextThread({
          text: formatProps.text,
          platform: 'Bluesky',
          maxLength: BLUESKY_MAX_LENGTH,
          measure: (value) => blueskyTextLength({ text: value }).length,
        }),
      validate: validateBluesky,
      async connect(connectProps) {
        const identifier = (connectProps.target ?? '').trim().replace(/^@/, '')
        if (!identifier)
          throw new PublishingFailure('rejected', 'Enter your Bluesky handle.')
        const signedIn = await signIn({ identifier, password: connectProps.token })
        return {
          identity: {
            externalId: signedIn.did,
            displayName: '@' + signedIn.handle,
            username: signedIn.handle,
            profileUrl: `https://bsky.app/profile/${signedIn.handle}`,
            permissions: [],
            capabilities: [...capabilities],
          },
        }
      },
      publish: createBlueskyPublish({
        transport,
        getPost,
        accountSession,
        pollMs: props.pollMs,
      }),
      async verify(verifyProps) {
        const match = postUri.exec(verifyProps.receipt.id ?? '')
        if (!match || match[1] !== verifyProps.account.externalId)
          return { verified: false }
        const signedIn = await accountSession(verifyProps)
        const { post } = await getPost({
          server: signedIn.server,
          accessJwt: signedIn.accessJwt,
          uri: verifyProps.receipt.id!,
          allowMissing: true,
        })
        return { verified: post?.uri === verifyProps.receipt.id }
      },
      async remove(removeProps) {
        const match = postUri.exec(removeProps.receipt.id ?? '')
        if (!match || match[1] !== removeProps.account.externalId)
          throw new PublishingFailure(
            'rejected',
            'This publication has no Bluesky post of this account to delete.',
          )
        const signedIn = await accountSession(removeProps)
        // Deleting a record that is already gone succeeds, so this is idempotent.
        const { response } = await transport.request({
          url: signedIn.server + '/xrpc/com.atproto.repo.deleteRecord',
          token: signedIn.accessJwt,
          mutation: true,
          body: { repo: match[1], collection, rkey: match[2] },
        })
        await response.body?.cancel().catch(() => undefined)
        return { removed: true }
      },
    },
  }
}

function createBlueskySession({
  transport,
}: {
  transport: ReturnType<typeof publishingTransport>
}) {
  // App-password sessions last about two hours; reuse one per account and password.
  const sessions = new Map<
    string,
    { did: string; handle: string; accessJwt: string; server: string; expiresAt: number }
  >()

  const sessionKey = (keyProps: { identifier: string; password: string }) =>
    createHash('sha256')
      .update(keyProps.identifier + '\0' + keyProps.password)
      .digest('hex')

  async function signIn(signInProps: { identifier: string; password: string }) {
    const key = sessionKey(signInProps)
    const cached = sessions.get(key)
    if (cached && cached.expiresAt > Date.now()) return cached
    const { response } = await transport.request({
      url: entryway + '/xrpc/com.atproto.server.createSession',
      body: { identifier: signInProps.identifier, password: signInProps.password },
    })
    const { data } = await transport.parse({ response, schema: session })
    const pds = data.didDoc?.service?.find((item) => item.id.endsWith('#atproto_pds'))
    const server =
      pds && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(pds.serviceEndpoint)
        ? pds.serviceEndpoint
        : entryway
    const value = {
      did: data.did,
      handle: data.handle,
      accessJwt: data.accessJwt,
      server,
      expiresAt: Date.now() + 60 * 60 * 1000,
    }
    // Later calls sign in with the account's DID rather than its handle.
    sessions.set(key, value)
    sessions.set(
      sessionKey({ identifier: data.did, password: signInProps.password }),
      value,
    )
    return value
  }

  const accountSession = (sessionProps: { account: PublishingAccount; token: string }) =>
    signIn({ identifier: sessionProps.account.externalId, password: sessionProps.token })

  async function getPost(getProps: {
    server: string
    accessJwt: string
    uri: string
    allowMissing?: boolean
  }) {
    const match = postUri.exec(getProps.uri)
    if (!match) return { post: undefined }
    const query = new URLSearchParams({ repo: match[1]!, collection, rkey: match[2]! })
    const { response } = await transport.request({
      url: getProps.server + '/xrpc/com.atproto.repo.getRecord?' + query,
      token: getProps.accessJwt,
      allowMissing: getProps.allowMissing,
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return { post: undefined }
    }
    const { data } = await transport.parse({ response, schema: strongRef })
    return { post: data }
  }

  return { signIn, accountSession, getPost }
}

const validateBluesky: NonNullable<PublishingAdapter['validate']> = async (
  validateProps,
) => {
  const errors = validateProps.payload.text.flatMap((text, index) => {
    const { length } = blueskyTextLength({ text })
    return length > BLUESKY_MAX_LENGTH
      ? [
          `Post ${index + 1} is ${length}/${BLUESKY_MAX_LENGTH} characters. Edit that segment.`,
        ]
      : []
  })
  const media = validateProps.payload.media
  const videos = media.filter((item) => videoType.test(item.name))
  const images = media.filter((item) => imageType.test(item.name))
  const unsupported = media.filter(
    (item) => !videoType.test(item.name) && !imageType.test(item.name),
  )
  unsupported.forEach((item) =>
    errors.push(
      item.name +
        ' must be a JPEG, PNG, WebP, GIF image or MP4, MOV, WebM video for Bluesky.',
    ),
  )
  if (videos.length && images.length)
    errors.push('Bluesky posts can attach either one video or images, not both.')
  if (videos.length > 1) errors.push('Bluesky accepts at most one video per post.')
  videos.forEach((item) => {
    if (item.size > VIDEO_MAX_BYTES)
      errors.push(item.name + ' must be at most 100 MB for Bluesky.')
  })
  if (images.length > 4) errors.push('Bluesky accepts at most four images per post.')
  images.forEach((item) => {
    if (item.size > IMAGE_MAX_BYTES)
      errors.push(item.name + ' must be at most 1 MB for Bluesky.')
  })
  const warnings = [
    'Bluesky posts cannot be edited after publishing. Review the text carefully.',
  ]
  if (videos.length) warnings.push('The selected video attaches to the first post.')
  else if (images.length) warnings.push('Selected images attach to the first post.')
  if (media.some((item) => !item.alt))
    warnings.push('Add alt text to every image; Bluesky shows it to screen reader users.')
  return { errors, warnings }
}

function createBlueskyPublish({
  transport,
  getPost,
  accountSession,
  pollMs,
}: {
  transport: ReturnType<typeof publishingTransport>
  getPost: ReturnType<typeof createBlueskySession>['getPost']
  accountSession: ReturnType<typeof createBlueskySession>['accountSession']
  pollMs?: number
}): NonNullable<PublishingAdapter['publish']> {
  return async (publishProps) => {
    const signedIn = await accountSession(publishProps)
    const text = publishProps.payload.text[publishProps.part] ?? ''
    let reply:
      | { root: z.infer<typeof strongRef>; parent: z.infer<typeof strongRef> }
      | undefined
    if (publishProps.part) {
      const rootUri = publishProps.previous[0]?.id
      const parentUri = publishProps.previous.at(-1)?.id
      const [root, parent] = await Promise.all(
        [rootUri, parentUri].map(async (uri) =>
          uri
            ? (
                await getPost({
                  server: signedIn.server,
                  accessJwt: signedIn.accessJwt,
                  uri,
                })
              ).post
            : undefined,
        ),
      )
      if (!root || !parent)
        throw new PublishingFailure(
          'rejected',
          'Bluesky could not find the earlier posts of this thread. Finish the thread manually.',
        )
      reply = { root, parent }
    }
    const videoMedia = publishProps.part
      ? undefined
      : publishProps.media.find((item) => videoType.test(item.info.name))
    let embed: Record<string, unknown> | undefined
    if (videoMedia) {
      const { blob } = await uploadBlueskyVideo({
        transport,
        server: signedIn.server,
        accessJwt: signedIn.accessJwt,
        did: signedIn.did,
        media: videoMedia,
        pollMs,
      })
      embed = {
        $type: 'app.bsky.embed.video',
        video: blob,
        ...(videoMedia.info.alt ? { alt: videoMedia.info.alt } : {}),
      }
    } else if (!publishProps.part && publishProps.media.length) {
      const images = await publishProps.media.reduce<
        Promise<{ alt: string; image: unknown }[]>
      >(async (uploaded, media) => {
        const { response } = await transport.request({
          url: signedIn.server + '/xrpc/com.atproto.repo.uploadBlob',
          token: signedIn.accessJwt,
          mutation: true,
          raw: {
            bytes: media.bytes,
            contentType:
              'image/' +
              media.info.name.split('.').pop()!.toLowerCase().replace('jpg', 'jpeg'),
          },
        })
        const { data } = await transport.parse({
          response,
          schema: z.object({ blob: z.record(z.string(), z.unknown()) }),
          mutation: true,
        })
        return [...(await uploaded), { alt: media.info.alt ?? '', image: data.blob }]
      }, Promise.resolve([]))
      embed = { $type: 'app.bsky.embed.images', images }
    }
    const { facets } = blueskyFacets({ text })
    const { response } = await transport.request({
      url: signedIn.server + '/xrpc/com.atproto.repo.createRecord',
      token: signedIn.accessJwt,
      mutation: true,
      body: {
        repo: signedIn.did,
        collection,
        record: {
          $type: collection,
          text,
          createdAt: new Date().toISOString(),
          ...(facets.length ? { facets } : {}),
          ...(reply ? { reply } : {}),
          ...(embed ? { embed } : {}),
        },
      },
    })
    const { data } = await transport.parse({
      response,
      schema: strongRef,
      mutation: true,
    })
    const rkey = postUri.exec(data.uri)![2]
    return {
      receipt: {
        id: data.uri,
        url: `https://bsky.app/profile/${signedIn.did}/post/${rkey}`,
        at: new Date().toISOString(),
        verification: 'provider-confirmed',
      },
    }
  }
}
