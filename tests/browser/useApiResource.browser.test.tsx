import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { useApiResource } from '../../src/utils/api/useApiResource/useApiResource'
import type { ApiEventFilter } from '../../src/utils/api/apiEvents/matchesApiEvent/matchesApiEvent'
import { API_EVENTS_CLOSE_GRACE_MS } from '../../src/utils/api/apiEvents/subscribeApiEvents/subscribeApiEvents'

/** Stands in for `/api/events`: the test pushes the server's change events. */
class FakeEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  static instances: FakeEventSource[] = []
  readyState = FakeEventSource.OPEN
  onmessage: ((message: MessageEvent) => void) | null = null
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this)
  }
  close(): void {
    this.readyState = FakeEventSource.CLOSED
  }
  emit(data: Record<string, unknown>): void {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(data) }))
  }
}

const fetches: string[] = []

beforeEach(() => {
  FakeEventSource.instances = []
  fetches.length = 0
  vi.stubGlobal('EventSource', FakeEventSource)
  mockApi(async ({ url: input }) => {
    if (
      ![
        '/api/features/checkout',
        '/api/features/checkout/history',
        '/api/agent-types',
      ].includes(input)
    )
      return
    fetches.push(input)
    return new Response(JSON.stringify({ path: input, count: fetches.length }), {
      headers: { 'content-type': 'application/json' },
    })
  })
})

afterEach(async () => {
  // Unmount, then let the shared stream's close grace run out, so the next
  // test starts with no connection, as a fresh page would.
  await cleanup()
  await new Promise((resolve) => setTimeout(resolve, API_EVENTS_CLOSE_GRACE_MS + 50))
  vi.unstubAllGlobals()
})

function Resource(props: { path: string; events?: ApiEventFilter }) {
  const resource = useApiResource<{ count: number }>({
    path: props.path,
    ...(props.events ? { events: props.events } : {}),
  })
  return <p>{resource.data ? `${props.path} loaded` : 'loading'}</p>
}

/** A fresh SWR cache per test, so earlier tests' data cannot satisfy a fetch. */
async function renderResources(props: {
  resources: { path: string; events?: ApiEventFilter }[]
}) {
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      {props.resources.map((resource) => (
        <Resource key={resource.path} {...resource} />
      ))}
    </SWRConfig>,
  )
  await Promise.all(
    props.resources.map((resource) =>
      expect.element(screen.getByText(`${resource.path} loaded`)).toBeInTheDocument(),
    ),
  )
  return { screen }
}

const count = (path: string): number => fetches.filter((item) => item === path).length
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 400))

const featureEvents = {
  types: ['features-changed', 'project-file-changed'],
  featureId: 'checkout',
}

test('every resource on the page shares one event stream', async () => {
  const { screen } = await renderResources({
    resources: [
      { path: '/api/features/checkout', events: featureEvents },
      { path: '/api/features/checkout/history' },
      { path: '/api/agent-types', events: { types: [] } },
    ],
  })
  expect(FakeEventSource.instances).toHaveLength(1)
  expect(FakeEventSource.instances[0]?.url).toBe('/api/events')
  await screen.unmount()
  // The stream closes shortly after its last listener leaves.
  expect(FakeEventSource.instances[0]?.readyState).toBe(FakeEventSource.OPEN)
  await expect
    .poll(() => FakeEventSource.instances[0]?.readyState, {
      timeout: API_EVENTS_CLOSE_GRACE_MS * 3,
    })
    .toBe(FakeEventSource.CLOSED)
})

test('a feature page refetches for its own feature only', async () => {
  await renderResources({
    resources: [{ path: '/api/features/checkout', events: featureEvents }],
  })
  const source = FakeEventSource.instances[0]!
  source.emit({ type: 'connected' })
  source.emit({ type: 'features-changed', paths: ['search/feature.ts'] })
  source.emit({ type: 'open-file', path: 'checkout/feature.ts' })
  await settle()
  expect(count('/api/features/checkout')).toBe(1)

  source.emit({
    type: 'features-changed',
    paths: ['search/a.ts', 'checkout/.agent-center/state.json'],
  })
  await expect.poll(() => count('/api/features/checkout')).toBe(2)
})

test('changes that arrive close together cause one refetch', async () => {
  await renderResources({
    resources: [{ path: '/api/features/checkout', events: featureEvents }],
  })
  const source = FakeEventSource.instances[0]!
  ;['a', 'b', 'c', 'd'].forEach((name) =>
    source.emit({ type: 'features-changed', paths: [`checkout/${name}.ts`] }),
  )
  await expect.poll(() => count('/api/features/checkout')).toBe(2)
  await settle()
  expect(count('/api/features/checkout')).toBe(2)
})

test('a reconnect refetches, since events may have been missed', async () => {
  await renderResources({
    resources: [{ path: '/api/agent-types', events: { types: [] } }],
  })
  const source = FakeEventSource.instances[0]!
  source.emit({ type: 'connected' })
  await settle()
  expect(count('/api/agent-types')).toBe(1)
  source.emit({ type: 'connected' })
  await expect.poll(() => count('/api/agent-types')).toBe(2)
})

afterEach(expectEveryRequestMocked)
