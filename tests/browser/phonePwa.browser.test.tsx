import { conversationBackground } from './utils/conversationBackground'
import {
  stubApi as mockApi,
  expectEveryRequestMocked,
  phoneEmailBadgeResponse,
} from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { SWRConfig } from 'swr'
import { PhoneGlobalShell } from '../../src/app/shells/PhoneLayout/PhoneGlobalShell'
import { NativeShareButton } from '../../src/components/ui/NativeShareButton/NativeShareButton'
import { PersonalAssistantSidebar } from '../../src/modules/conversations/ui/PersonalAssistantSidebar/PersonalAssistantSidebar'
import {
  agentDraftKey,
  readAgentDraft,
} from '../../src/modules/conversations/lib/agentDrafts/agentDrafts'
import { useDraftAttachments } from '../../src/modules/conversations/lib/useDraftAttachments/useDraftAttachments'
import { usePhoneShareImport } from '../../src/modules/phoneAccess/ui/phoneShareImport/phoneShareImport'
import { usePhoneWakeLock } from '../../src/modules/phoneAccess/ui/phoneWakeLock/phoneWakeLock'

const originalUrl = window.location.href
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', originalUrl)
  localStorage.removeItem('agent-center:phone-keep-awake')
  await page.viewport(1280, 800)
})

test('native share sends the selected data to the operating system', async () => {
  await page.viewport(390, 844)
  const share = vi.fn(async () => undefined)
  Object.defineProperty(navigator, 'share', { configurable: true, value: share })
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
  try {
    const screen = await render(
      <NativeShareButton label='Share response' data={{ text: 'An agent response' }} />,
    )
    await screen.getByRole('button', { name: 'Share response' }).click()
    expect(share).toHaveBeenCalledWith({ text: 'An agent response' })
  } finally {
    Reflect.deleteProperty(navigator, 'share')
    Reflect.deleteProperty(navigator, 'canShare')
  }
})

function SharedPreview() {
  const imported = usePhoneShareImport({ enabled: true })
  return (
    <div>
      {imported.content?.text}
      {imported.content?.files.map((file) => (
        <span key={file.name}>{file.name}</span>
      ))}
      <button onClick={() => void imported.dismiss()}>Dismiss</button>
    </div>
  )
}

test('shared text and files are recovered from the on-device share target and can be dismissed', async () => {
  const id = crypto.randomUUID()
  const cache = await caches.open('agent-center-phone-shares-v1')
  const content = new FormData()
  content.set('text', 'Research this link')
  content.set('url', 'https://example.com/')
  content.append('files', new File(['sample'], 'notes.txt', { type: 'text/plain' }))
  await cache.put(`/shared/${id}`, new Response(content))
  const location = new URL(originalUrl)
  location.searchParams.set('share', id)
  window.history.replaceState(null, '', location.href)
  const screen = await render(<SharedPreview />)
  await expect.element(screen.getByText(/Research this link/)).toBeVisible()
  await expect.element(screen.getByText('notes.txt')).toBeVisible()
  await screen.getByRole('button', { name: 'Dismiss' }).click()
  await expect
    .poll(() => new URL(window.location.href).searchParams.has('share'))
    .toBe(false)
  expect(await cache.match(`/shared/${id}`)).toBeUndefined()
})

function DraftFiles(props: { conversationId: string }) {
  const draft = useDraftAttachments({
    draftKey: agentDraftKey('conversation', props.conversationId),
  })
  return (
    <>
      {draft.attachments.map((file) => (
        <span key={file.name}>{file.name}</span>
      ))}
    </>
  )
}

test('using shared content creates an assistant draft without sending it', async () => {
  await page.viewport(390, 844)
  const id = crypto.randomUUID()
  const conversationId = `shared-${id}`
  const cache = await caches.open('agent-center-phone-shares-v1')
  const data = new FormData()
  data.set('text', 'Review this document')
  data.append('files', new File(['notes'], 'review.txt', { type: 'text/plain' }))
  await cache.put(`/shared/${id}`, new Response(data))
  const target = new URL(originalUrl)
  target.pathname = '/personal/'
  target.searchParams.set('share', id)
  target.hash = '#/personal-assistant'
  window.history.replaceState(null, '', target.href)
  const posted: string[] = []
  const openConversation = vi.fn()
  mockApi(async ({ url: input, init }) => {
    const emailBadge = phoneEmailBadgeResponse(input)
    if (emailBadge) return emailBadge
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    const background = conversationBackground(input)
    if (background) return background
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = new URL(String(input), window.location.origin).pathname
    if (path === `/api/agent-conversations/${conversationId}`)
      return Response.json({
        conversation: { ...assistantConversation, id: conversationId, messages: [] },
      })
    if (init?.method === 'POST') {
      posted.push(path)
      if (path === '/api/agent-conversations')
        return Response.json({ conversation: { id: conversationId } })
    }
    if (path === '/api/agents/sidebar')
      return Response.json({ agentConversations: { groups: [] } })
    if (path === '/api/agent-models') return Response.json({ models: [] })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <PersonalAssistantSidebar embedded onSelectConversation={openConversation} />
    </SWRConfig>,
  )
  await expect.element(screen.getByText('review.txt')).toBeVisible()
  await screen.getByRole('button', { name: 'New agent with shared content' }).click()
  await expect.poll(() => openConversation.mock.calls[0]?.[0]).toBe(conversationId)
  expect(readAgentDraft('conversation', conversationId)).toBe('Review this document')
  expect(posted).toEqual(['/api/agent-conversations'])
  expect(await cache.match(`/shared/${id}`)).toBeUndefined()
  await screen.rerender(<DraftFiles conversationId={conversationId} />)
  await expect.element(screen.getByText('review.txt')).toBeVisible()
})

function ChatLock(props: { open: boolean }) {
  usePhoneWakeLock({ chatOpen: props.open })
  return <p>Chat</p>
}

test('the wake lock is requested in chat and released when the chat closes', async () => {
  localStorage.setItem('agent-center:phone-keep-awake', '1')
  const release = vi.fn(async () => undefined)
  const request = vi.fn(async () => ({ released: false, release }))
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
  try {
    const screen = await render(<ChatLock open />)
    await expect.poll(() => request.mock.calls.length).toBeGreaterThan(0)
    await screen.rerender(<ChatLock open={false} />)
    await expect.poll(() => release.mock.calls.length).toBeGreaterThan(0)
  } finally {
    Reflect.deleteProperty(navigator, 'wakeLock')
  }
})

const assistantConversation = {
  id: 'pa-1',
  typeId: 'personal-assistant',
  typeName: 'Personal Assistant',
  typeBuiltIn: true,
  title: 'Daily standup',
  modelId: 'claude-opus-5-5',
  effort: 'medium',
  workspaceId: 'main',
  messageCount: 1,
  lastActivityAt: '2026-12-20T10:00:00.000Z',
  createdAt: '2026-12-20T09:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
}

test.each([
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
])(
  'settling the open assistant conversation on $name returns to the list',
  async (props) => {
    await page.viewport(props.width, props.height)
    const posted: { path: string; body: unknown }[] = []
    mockApi(async ({ url: input, init }) => {
      const emailBadge = phoneEmailBadgeResponse(input)
      if (emailBadge) return emailBadge
      if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
        return Response.json({ notifications: [], unreadCount: 0 })
      const background = conversationBackground(input)
      if (background) return background
      if (input === '/gateway/capabilities') return new Response('<!doctype html>')
      const path = new URL(String(input), window.location.origin).pathname
      if (init?.method === 'POST')
        posted.push({
          path,
          body: init.body ? JSON.parse(String(init.body)) : undefined,
        })
      if (path === '/api/agents/sidebar')
        return Response.json({
          agentConversations: { groups: [{ conversations: [assistantConversation] }] },
        })
      if (path === '/api/agent-conversations/pa-1/inbox')
        return Response.json({ ok: true })
      if (path === '/api/agent-conversations/pa-1')
        return Response.json({
          conversation: { ...assistantConversation, messages: [] },
        })
      if (path === '/api/agent-models') return Response.json({ models: [] })
    })
    const cleared = vi.fn()
    const screen = await render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <PersonalAssistantSidebar
          embedded
          conversationId='pa-1'
          onClearConversation={cleared}
        />
      </SWRConfig>,
    )
    await screen.getByRole('button', { name: 'Settle conversation' }).click()
    await expect.poll(() => posted.some((call) => call.path.includes('pa-1'))).toBe(true)
    await expect
      .element(screen.getByRole('button', { name: /^Back to agents/ }))
      .not.toBeInTheDocument()
    expect(cleared).toHaveBeenCalled()
    // Every settle is offered back, as on the project rail.
    const undo = screen.getByRole('button', { name: 'Undo' })
    await expect.element(undo).toBeVisible()
    await undo.click()
    await expect
      .poll(() => posted.some((call) => JSON.stringify(call.body).includes('unarchive')))
      .toBe(true)
    await expect.element(undo).not.toBeInTheDocument()
    // Undo reopens the conversation it took you out of.
    await expect
      .element(screen.getByRole('button', { name: /^Back to agents/ }))
      .toBeVisible()
  },
)

test('settling a working assistant conversation asks for confirmation first', async () => {
  const working = { ...assistantConversation, workingSince: '2026-12-20T10:00:00.000Z' }
  const posted: { path: string; body: unknown }[] = []
  mockApi(async ({ url: input, init }) => {
    const emailBadge = phoneEmailBadgeResponse(input)
    if (emailBadge) return emailBadge
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    const background = conversationBackground(input)
    if (background) return background
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = new URL(String(input), window.location.origin).pathname
    if (init?.method === 'POST')
      posted.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined })
    if (path === '/api/agents/sidebar')
      return Response.json({
        agentConversations: { groups: [{ conversations: [working] }] },
      })
    if (path === '/api/agent-conversations/pa-1/inbox') return Response.json({ ok: true })
    if (path === '/api/agent-conversations/pa-1')
      return Response.json({ conversation: { ...working, messages: [] } })
    if (path === '/api/agent-models') return Response.json({ models: [] })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <PersonalAssistantSidebar embedded conversationId='pa-1' />
    </SWRConfig>,
  )
  const archived = () =>
    posted.some((call) => JSON.stringify(call.body) === '{"action":"archive"}')
  await screen.getByRole('button', { name: 'Settle conversation' }).click()
  const dialog = screen.getByRole('alertdialog')
  await expect.element(dialog.getByText('Settle a running agent?')).toBeVisible()
  await screen.getByRole('button', { name: 'Cancel' }).click()
  await expect.element(dialog).not.toBeInTheDocument()
  expect(archived()).toBe(false)
  await expect
    .element(screen.getByRole('button', { name: /^Back to agents/ }))
    .toBeVisible()

  await screen.getByRole('button', { name: 'Settle conversation' }).click()
  await screen.getByRole('button', { name: 'Settle', exact: true }).click()
  await expect.poll(archived).toBe(true)
  await expect
    .element(screen.getByRole('button', { name: /^Back to agents/ }))
    .not.toBeInTheDocument()
})

test('on a phone the assistant list scrolls under the header, with Chat and Jobs in it', async () => {
  await page.viewport(390, 844)
  mockApi(async ({ url: input }) => {
    const emailBadge = phoneEmailBadgeResponse(input)
    if (emailBadge) return emailBadge
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    const background = conversationBackground(input)
    if (background) return background
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = new URL(String(input), window.location.origin).pathname
    if (path === '/api/agents/sidebar')
      return Response.json({
        agentConversations: { groups: [{ conversations: [assistantConversation] }] },
      })
  })
  window.location.hash = '#/personal-assistant'
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <PhoneGlobalShell page='personal-assistant'>
        <p>Assistant page</p>
      </PhoneGlobalShell>
    </SWRConfig>,
  )
  await expect.element(screen.getByText('Daily standup')).toBeVisible()
  const header = screen.getByRole('banner').element()
  expect(header.contains(screen.getByRole('tab', { name: 'Jobs' }).element())).toBe(true)
  const column = document.querySelector<HTMLElement>(
    '[data-phone-content] [data-phone-scroll-under]',
  )!
  expect(column.contains(screen.getByText('Daily standup').element())).toBe(true)
  expect(getComputedStyle(column).overflowY).toBe('auto')
  expect(column.getBoundingClientRect().top).toBe(0)
  await expect
    .poll(() => parseFloat(getComputedStyle(column).paddingTop))
    .toBeGreaterThan(header.getBoundingClientRect().height)
})

afterEach(expectEveryRequestMocked)
