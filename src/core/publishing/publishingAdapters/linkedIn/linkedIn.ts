import { z } from 'zod'
import { PublishingFailure, type PublishingAdapter } from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'

const endpoint = 'https://api.linkedin.com/v2'
const capabilities = ['text', 'immediate', 'url', 'identity', 'rate-limits'] as const
const urn = /^urn:li:(?:share|ugcPost):\d+$/

export function linkedInAdapter(props: { fetch?: typeof fetch } = {}): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)
  return {
    adapter: {
      contractVersion: 1,
      version: 1,
      id: 'linkedin',
      label: 'LinkedIn',
      capabilities: [...capabilities],
      manualUrl: 'https://www.linkedin.com/feed/',
      async validate(props) {
        return {
          errors:
            props.payload.text[0].length > 3000
              ? ['Shorten the LinkedIn post to 3,000 characters.']
              : [],
          warnings: [
            'API publication uses the connected personal profile and public visibility.',
          ],
        }
      },
      async connect(props) {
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
        return {
          identity: {
            externalId: data.sub,
            displayName: data.name,
            permissions: [],
            capabilities: [...capabilities],
          },
        }
      },
      async publish(props) {
        const { response } = await transport.request({
          url: endpoint + '/ugcPosts',
          token: props.token,
          mutation: true,
          headers: { 'X-Restli-Protocol-Version': '2.0.0' },
          body: {
            author: 'urn:li:person:' + props.account.externalId,
            lifecycleState: 'PUBLISHED',
            specificContent: {
              'com.linkedin.ugc.ShareContent': {
                shareCommentary: { text: props.payload.text[0] },
                shareMediaCategory: 'NONE',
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
    },
  }
}
