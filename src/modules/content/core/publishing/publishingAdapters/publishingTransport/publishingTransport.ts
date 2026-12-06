import { z } from 'zod'
import { PublishingFailure } from '../publishingAdapters'

export function publishingTransport(props: { fetch?: typeof fetch } = {}) {
  const send = props.fetch ?? fetch
  async function request(props: {
    url: string
    /** Sent as a Bearer token unless `tokenHeader` names another header; omit for unauthenticated calls. */
    token?: string
    /** Header that carries the token instead of Authorization, such as dev.to's `api-key`. */
    tokenHeader?: string
    body?: unknown
    /** Binary upload body; sent as-is with its content type. */
    raw?: { bytes: Buffer; contentType: string }
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    headers?: Record<string, string>
    mutation?: boolean
    allowMissing?: boolean
    signal?: AbortSignal
  }) {
    const hasBody = props.body !== undefined || props.raw !== undefined
    const response = await send(props.url, {
      method: props.method ?? (hasBody ? 'POST' : 'GET'),
      headers: {
        ...(props.token === undefined
          ? {}
          : props.tokenHeader
            ? { [props.tokenHeader]: props.token }
            : { Authorization: 'Bearer ' + props.token }),
        Accept: 'application/json',
        ...(props.raw
          ? { 'Content-Type': props.raw.contentType }
          : props.body === undefined
            ? {}
            : { 'Content-Type': 'application/json' }),
        ...props.headers,
      },
      body: props.raw
        ? new Uint8Array(props.raw.bytes)
        : props.body === undefined
          ? undefined
          : JSON.stringify(props.body),
      redirect: 'error',
      signal: props.signal
        ? AbortSignal.any([
            props.signal,
            AbortSignal.timeout(props.raw ? 180_000 : 15_000),
          ])
        : AbortSignal.timeout(props.raw ? 180_000 : 15_000),
    }).catch(() => {
      throw new PublishingFailure(
        props.mutation ? 'uncertain' : 'retryable',
        props.mutation
          ? 'The provider may have accepted the request. Check the destination before proceeding.'
          : 'The provider could not be reached.',
      )
    })
    if (response.ok || (props.allowMissing && response.status === 404))
      return { response }
    await response.body?.cancel().catch(() => undefined)
    const retry = response.headers.get('retry-after')
    const reset = response.headers.get('x-rate-limit-reset')
    const retryAt = retry
      ? /^\d+$/.test(retry)
        ? Date.now() + Number(retry) * 1000
        : Date.parse(retry)
      : reset
        ? Number(reset) * 1000
        : undefined
    if (
      response.status === 429 ||
      (response.status === 403 &&
        (retry || response.headers.get('x-ratelimit-remaining') === '0'))
    )
      throw new PublishingFailure(
        'retryable',
        'The provider rate limit was reached.',
        Number.isFinite(retryAt) ? retryAt : undefined,
      )
    if (response.status === 401 || response.status === 403)
      throw new PublishingFailure(
        'auth',
        'The provider refused access. Check account permissions, API access and credential expiry.',
      )
    if (response.status >= 500 || [408, 425].includes(response.status))
      throw new PublishingFailure(
        props.mutation ? 'uncertain' : 'retryable',
        'The provider did not return a definite result.',
      )
    throw new PublishingFailure(
      'rejected',
      `The provider rejected the request (HTTP ${response.status}). Check the account and preview.`,
    )
  }

  async function parse<T>(props: {
    response: Response
    schema: z.ZodType<T>
    mutation?: boolean
  }) {
    const reader = props.response.body?.getReader()
    try {
      let size = 0
      const chunks: Uint8Array[] = []
      if (reader) {
        const consume = async (): Promise<void> => {
          const chunk = await reader.read()
          if (chunk.done) return
          size += chunk.value.byteLength
          if (size > 1024 * 1024) throw new Error()
          chunks.push(chunk.value)
          await consume()
        }
        await consume()
      }
      return {
        data: props.schema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))),
      }
    } catch {
      throw new PublishingFailure(
        props.mutation ? 'uncertain' : 'retryable',
        'The provider returned an unreadable response.',
      )
    } finally {
      await reader?.cancel().catch(() => undefined)
    }
  }
  return { request, parse }
}
