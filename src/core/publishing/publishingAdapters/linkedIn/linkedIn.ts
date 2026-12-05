import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import {
  PublishingFailure,
  type PublishingAccount,
  type PublishingAdapter,
} from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'
import { markdownToPlainText } from '../../markdownToPlainText/markdownToPlainText'

const endpoint = 'https://api.linkedin.com/v2'
const capabilities = [
  'text',
  'images',
  'video',
  'multiple-media',
  'immediate',
  'delete',
  'url',
  'identity',
  'rate-limits',
] as const
const urn = /^urn:li:(?:share|ugcPost):\d+$/
const asset = /^urn:li:digitalmediaAsset:[\w-]{1,120}$/
const organization = /^(?:urn:li:)?organization:(\d{1,20})$/
const supportedImage = /\.(jpe?g|png|gif)$/i
const postingRoles = ['ADMINISTRATOR', 'CONTENT_ADMINISTRATOR']
const restli = { 'X-Restli-Protocol-Version': '2.0.0' }
export const linkedInVideoSize = 200_000_000
const maxImages = 9

const register = z.object({
  value: z.object({
    asset: z.string().regex(asset),
    uploadMechanism: z.object({
      'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': z.object({
        uploadUrl: z.url({ protocol: /^https$/ }),
        headers: z.record(z.string(), z.string()).optional(),
      }),
    }),
  }),
})
const assetStatus = z.object({
  recipes: z
    .array(z.object({ recipe: z.string().optional(), status: z.string() }))
    .optional(),
  status: z.string().optional(),
})

/** Personal accounts store the OIDC subject; organizations store `organization:<id>`. */
export function linkedInAuthor(props: {
  account: Pick<PublishingAccount, 'externalId'>
}) {
  const org = organization.exec(props.account.externalId)
  return {
    author: org
      ? 'urn:li:organization:' + org[1]
      : 'urn:li:person:' + props.account.externalId,
  }
}

function linkedInHost(props: { url: string }) {
  const { hostname, protocol } = new URL(props.url)
  return (
    protocol === 'https:' &&
    (hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com'))
  )
}

/** LinkedIn shows Markdown literally and publishes one post, so a thread is joined. */
export function formatLinkedInText(props: { text: string[] }): {
  text: string[]
  warnings: string[]
} {
  const converted = props.text.map((segment) =>
    markdownToPlainText({ markdown: segment }),
  )
  const warnings: string[] = []
  if (props.text.length > 1)
    warnings.push('LinkedIn publishes a single post, so the thread segments were joined.')
  if (converted.some((item) => item.removedImages))
    warnings.push(
      'LinkedIn posts are plain text, so inline images were removed. Select them as media to attach them.',
    )
  return { text: [converted.map((item) => item.text).join('\n\n')], warnings }
}

export function linkedInAdapter(props: { fetch?: typeof fetch } = {}): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)
  return {
    adapter: {
      contractVersion: 1,
      version: 3,
      id: 'linkedin',
      label: 'LinkedIn',
      capabilities: [...capabilities],
      manualUrl: 'https://www.linkedin.com/feed/',
      formatText: formatLinkedInText,
      accountTarget:
        'Organization (urn:li:organization:<id>); leave empty for your personal profile',
      async validate(props) {
        const errors =
          props.payload.text.length > 1
            ? ['LinkedIn publishes a single post. Remove the thread segments.']
            : props.payload.text[0].length > 3000
              ? ['Shorten the LinkedIn post to 3,000 characters.']
              : []
        const warnings = [
          props.account && organization.test(props.account.externalId)
            ? 'API publication posts as the connected organization page with public visibility.'
            : 'API publication uses the connected personal profile and public visibility.',
        ]
        if (props.account) {
          const videos = props.payload.media.filter((media) => /\.mp4$/i.test(media.name))
          if (
            videos.length &&
            (props.payload.media.length !== 1 || videos[0].size > linkedInVideoSize)
          )
            errors.push(
              'Select one MP4 video up to 200 MB, without any other attachments.',
            )
          if (!videos.length && props.payload.media.length > maxImages)
            errors.push(`Select at most ${maxImages} images for LinkedIn.`)
          props.payload.media
            .filter((media) => !/\.mp4$/i.test(media.name))
            .forEach((media) => {
              if (!supportedImage.test(media.name))
                errors.push(media.name + ' must be JPEG, PNG or GIF for LinkedIn.')
            })
          if (props.payload.media.length)
            warnings.push(
              'LinkedIn processes uploaded media before the post goes live and may reject unsupported dimensions or encodings.',
            )
        }
        return { errors, warnings }
      },
      async connect(props) {
        const target = props.target?.trim()
        const org = target ? organization.exec(target) : undefined
        if (org) {
          const { response } = await transport.request({
            url: endpoint + '/organizationAcls?q=roleAssignee&state=APPROVED&count=100',
            token: props.token,
            headers: restli,
          })
          const { data } = await transport.parse({
            response,
            schema: z.object({
              elements: z
                .array(
                  z.object({
                    organization: z.string().optional(),
                    organizationTarget: z.string().optional(),
                    role: z.string(),
                  }),
                )
                .max(1000),
            }),
          })
          const roles = data.elements
            .filter(
              (item) =>
                (item.organization ?? item.organizationTarget) ===
                'urn:li:organization:' + org[1],
            )
            .map((item) => item.role)
          const role = postingRoles.find((item) => roles.includes(item))
          if (!role)
            throw new PublishingFailure(
              'auth',
              'LinkedIn did not report an approved administrator or content administrator role for that organization.',
            )
          const { response: lookup } = await transport.request({
            url: endpoint + '/organizations/' + org[1],
            token: props.token,
            allowMissing: true,
          })
          const name = lookup.ok
            ? (
                await transport.parse({
                  response: lookup,
                  schema: z.object({ localizedName: z.string().min(1).max(240) }),
                })
              ).data.localizedName
            : 'LinkedIn organization ' + org[1]
          if (!lookup.ok) await lookup.body?.cancel().catch(() => undefined)
          return {
            identity: {
              externalId: 'organization:' + org[1],
              displayName: name,
              permissions: ['organization:' + role.toLowerCase()],
              capabilities: [...capabilities],
            },
          }
        }
        const { response } = await transport.request({
          url: endpoint + '/userinfo',
          token: props.token,
        })
        const { data } = await transport.parse({
          response,
          schema: z.object({
            sub: z.string().regex(/^[\w-]{1,120}$/),
            name: z.string().min(1).max(240),
          }),
        })
        // Re-checks pass the stored subject as the target; a mismatch means
        // the user typed something that is neither an organization nor them.
        if (target && target !== data.sub)
          throw new PublishingFailure(
            'rejected',
            'Enter an organization as urn:li:organization:<id>, or leave it empty for your personal profile.',
          )
        return {
          identity: {
            externalId: data.sub,
            displayName: data.name,
            permissions: [],
            capabilities: [...capabilities],
          },
        }
      },
      async prepareMedia(props) {
        const video = /\.mp4$/i.test(props.media.info.name)
        const { author } = linkedInAuthor({ account: props.account })
        const { response } = await transport.request({
          url: endpoint + '/assets?action=registerUpload',
          token: props.token,
          signal: props.signal,
          headers: restli,
          body: {
            registerUploadRequest: {
              recipes: [
                'urn:li:digitalmediaRecipe:' +
                  (video ? 'feedshare-video' : 'feedshare-image'),
              ],
              owner: author,
              serviceRelationships: [
                {
                  relationshipType: 'OWNER',
                  identifier: 'urn:li:userGeneratedContent',
                },
              ],
            },
          },
        })
        const { data } = await transport.parse({ response, schema: register })
        const upload =
          data.value.uploadMechanism[
            'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest'
          ]
        // The upload URL comes from the provider; never send the token elsewhere.
        if (!linkedInHost({ url: upload.uploadUrl }))
          throw new PublishingFailure(
            'rejected',
            'LinkedIn returned an unexpected media upload location.',
          )
        const { response: uploaded } = await transport.request({
          url: upload.uploadUrl,
          token: props.token,
          signal: props.signal,
          method: 'PUT',
          raw: {
            bytes: props.media.bytes,
            contentType: video ? 'video/mp4' : 'application/octet-stream',
          },
        })
        await uploaded.body?.cancel().catch(() => undefined)
        const id = data.value.asset.split(':').at(-1)!
        const { signal, token } = props
        async function available(props: { attempt: number }): Promise<void> {
          const { response } = await transport.request({
            url: endpoint + '/assets/' + encodeURIComponent(id),
            token,
            signal,
          })
          const { data: status } = await transport.parse({
            response,
            schema: assetStatus,
          })
          const states = [
            ...(status.recipes ?? []).map((item) => item.status),
            ...(status.status ? [status.status] : []),
          ]
          if (states.length && states.every((state) => state === 'AVAILABLE')) return
          if (states.some((state) => /ERROR|FAILED|ABANDONED/.test(state)))
            throw new PublishingFailure(
              'rejected',
              'LinkedIn rejected the media during processing. Check its encoding or publish manually.',
            )
          if (props.attempt >= 8)
            throw new PublishingFailure(
              'retryable',
              'LinkedIn has not finished processing the media.',
            )
          await delay(5_000, undefined, { signal }).catch(() => {
            throw new PublishingFailure(
              'retryable',
              'LinkedIn media processing timed out.',
            )
          })
          return available({ attempt: props.attempt + 1 })
        }
        await available({ attempt: 0 })
        return {
          prepared: {
            name: props.media.info.name,
            remoteId: data.value.asset,
            // Registered assets stay usable for a day; refresh well before then.
            expiresAt: Date.now() + 12 * 60 * 60_000,
          },
        }
      },
      async publish(props) {
        const assets = props.payload.media.map((item) => {
          const prepared = props.prepared?.find((entry) => entry.name === item.name)
          if (!prepared || prepared.expiresAt <= Date.now())
            throw new PublishingFailure(
              'retryable',
              'An approved LinkedIn attachment needs to be prepared again.',
            )
          return { item, prepared }
        })
        const video = assets.some(({ item }) => /\.mp4$/i.test(item.name))
        const { author } = linkedInAuthor({ account: props.account })
        const { response } = await transport.request({
          url: endpoint + '/ugcPosts',
          token: props.token,
          mutation: true,
          headers: restli,
          body: {
            author,
            lifecycleState: 'PUBLISHED',
            specificContent: {
              'com.linkedin.ugc.ShareContent': {
                shareCommentary: { text: props.payload.text[0] },
                shareMediaCategory: assets.length ? (video ? 'VIDEO' : 'IMAGE') : 'NONE',
                ...(assets.length
                  ? {
                      media: assets.map(({ item, prepared }) => ({
                        status: 'READY',
                        media: prepared.remoteId,
                        ...(item.alt ? { description: { text: item.alt } } : {}),
                      })),
                    }
                  : {}),
              },
            },
            visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
          },
        })
        const id = response.headers.get('x-restli-id')
        await response.body?.cancel().catch(() => undefined)
        if (!id || !urn.test(id))
          throw new PublishingFailure(
            'uncertain',
            'LinkedIn accepted the request without a usable post identifier.',
          )
        return {
          receipt: {
            id,
            url: 'https://www.linkedin.com/feed/update/' + encodeURIComponent(id) + '/',
            at: new Date().toISOString(),
            verification: 'provider-confirmed',
          },
        }
      },
      async remove(props) {
        if (!urn.test(props.receipt.id ?? ''))
          throw new PublishingFailure(
            'rejected',
            'This publication has no LinkedIn post identifier to delete.',
          )
        const { response } = await transport.request({
          url: endpoint + '/ugcPosts/' + encodeURIComponent(props.receipt.id!),
          token: props.token,
          method: 'DELETE',
          mutation: true,
          allowMissing: true,
          headers: restli,
        })
        await response.body?.cancel().catch(() => undefined)
        return { removed: true }
      },
    },
  }
}
