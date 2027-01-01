import { vi } from 'vitest'

/** A request the page made, with its JSON body parsed (an empty object when it has none). */
export type ApiRequest = {
  url: string
  method: string
  // Test handlers read whatever fields the page sends.
  // oxlint-disable-next-line typescript/no-explicit-any
  body: Record<string, any>
  init?: RequestInit
}

type Handler = (
  request: ApiRequest,
) => Response | undefined | Promise<Response | undefined>

let unmocked: string[] = []

/**
 * Stubs `fetch` with a handler that answers only the requests a test expects.
 * When the handler returns nothing, the page gets a 501 and the request is
 * recorded, and `expectEveryRequestMocked` fails the test naming it. A page
 * that starts making a new request then fails with that request's path and
 * operation, instead of rendering half a page or timing out.
 *
 * Call `afterEach(expectEveryRequestMocked)` in a test file that uses it.
 */
export function stubApi(handler: Handler) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    let body: ApiRequest['body'] = {}
    try {
      body = init?.body ? JSON.parse(String(init.body)) : {}
    } catch {
      body = {}
    }
    const label = `${method} ${url}${typeof body?.operation === 'string' ? ` (operation: ${body.operation})` : ''}`
    try {
      const response = await handler({ url, method, body, init })
      if (response) return response
    } catch (error) {
      unmocked.push(`${label}: ${String(error)}`)
      throw error
    }
    unmocked.push(label)
    return Response.json(
      { error: { message: `Not mocked by this test: ${label}` } },
      { status: 501 },
    )
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** Fails the test when the page made a request its `stubApi` handler did not answer. */
export function expectEveryRequestMocked() {
  const missing = [...new Set(unmocked)]
  unmocked = []
  if (missing.length)
    throw new Error(
      `The page made requests this test does not mock:\n  ${missing.join('\n  ')}\n` +
        "Answer each one in the test's stubApi handler with the shape the page expects.",
    )
}

/**
 * Answers the phone bottom bar's unread email badge request with no connected
 * accounts. Phone layout tests that do not test email return it first.
 */
export function phoneEmailBadgeResponse(url: string): Response | undefined {
  if (/^(?:\/p\/[^/]+|\/personal)?\/api\/email\/accounts$/.test(url))
    return Response.json({ accounts: [], detectedClis: [] })
  return undefined
}
