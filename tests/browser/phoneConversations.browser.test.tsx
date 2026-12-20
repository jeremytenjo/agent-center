import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { PhoneAgentTypeFilter } from '../../src/modules/phoneAccess/ui/PhoneAgentTypeFilter/PhoneAgentTypeFilter'
import { PhoneConversation } from '../../src/modules/phoneAccess/ui/PhoneConversation/PhoneConversation'
import {
  PhoneConversations,
  usePhoneAgentTypeFilter,
} from '../../src/modules/phoneAccess/ui/PhoneConversations/PhoneConversations'

const conversation = (props: {
  id: string
  title: string
  typeId: string
  typeName: string
  minutesAgo: number
  pinned?: boolean
  archived?: boolean
}) => {
  const at = new Date(Date.now() - props.minutesAgo * 60_000).toISOString()
  return {
    id: props.id,
    title: props.title,
    typeId: props.typeId,
    typeName: props.typeName,
    prompt: '',
    messages: [],
    createdAt: at,
    updatedAt: at,
    lastActivityAt: at,
    ...(props.pinned ? { pinnedAt: at } : {}),
    ...(props.archived ? { archivedAt: at } : {}),
  }
}

let conversations: ReturnType<typeof conversation>[] = []
let inboxCalls: { id: string; action: string }[] = []

beforeEach(() => {
  inboxCalls = []
  conversations = [
    conversation({
      id: 'a',
      title: 'Fix the build',
      typeId: 'task',
      typeName: 'Task',
      minutesAgo: 1,
    }),
    conversation({
      id: 'b',
      title: 'Launch post',
      typeId: 'content-agent',
      typeName: 'Content Agent',
      minutesAgo: 5,
      pinned: true,
    }),
    conversation({
      id: 'c',
      title: 'Tidy tests',
      typeId: 'task',
      typeName: 'Task',
      minutesAgo: 9,
    }),
    conversation({
      id: 'd',
      title: 'Old idea',
      typeId: 'recipe-agent',
      typeName: 'Recipe Agent',
      minutesAgo: 20,
      archived: true,
    }),
  ]
  vi.stubGlobal('EventSource', undefined)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = new URL(String(input), 'http://localhost').pathname
      const inbox = path.match(/\/api\/agent-conversations\/([^/]+)\/inbox$/)
      if (inbox && init?.method?.toUpperCase() === 'POST') {
        const id = decodeURIComponent(inbox[1]!)
        const { action } = JSON.parse(String(init.body)) as { action: string }
        inboxCalls.push({ id, action })
        conversations = conversations.map((item) =>
          item.id !== id
            ? item
            : action === 'pin'
              ? { ...item, pinnedAt: new Date().toISOString() }
              : action === 'unpin'
                ? { ...item, pinnedAt: undefined }
                : item,
        )
        return Response.json({ ok: true })
      }
      const one = path.match(/\/api\/agent-conversations\/([^/]+)$/)
      if (one) {
        const found = conversations.find(
          (item) => item.id === decodeURIComponent(one[1]!),
        )
        return Response.json({
          conversation: found,
          busy: false,
          progress: '',
          runtimeError: null,
          approval: null,
          question: null,
          activities: [],
        })
      }
      return Response.json({ conversations })
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function Harness() {
  const [selected, setSelected] = useState<string | null>(null)
  const filter = usePhoneAgentTypeFilter({ projectId: 'p1', selected })
  return (
    <>
      <PhoneAgentTypeFilter
        options={filter.options}
        active={filter.active}
        onSelect={setSelected}
      />
      <PhoneConversations
        projectId='p1'
        creating={false}
        onCloseCreate={() => undefined}
        typeFilter={filter.active}
        onClearTypeFilter={() => setSelected(null)}
      />
    </>
  )
}

const rowTitles = (list: Element): string[] =>
  [...list.querySelectorAll(':scope > li a > span:first-child > span.truncate')].map(
    (title) => title.textContent ?? '',
  )

test('pinned conversations sit in their own section above the rest', async () => {
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <Harness />
    </SWRConfig>,
  )
  const pinned = screen.getByRole('list', { name: 'Pinned' })
  await expect.element(pinned).toBeVisible()
  expect(rowTitles(pinned.element())).toEqual(['Launch post'])
  const rest = screen.getByRole('list', { name: 'Conversations' })
  expect(rowTitles(rest.element())).toEqual(['Fix the build', 'Tidy tests'])
  await expect.element(screen.getByRole('heading', { name: 'Pinned' })).toBeVisible()
})

test('the type filter lists active agent types and narrows the list', async () => {
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <Harness />
    </SWRConfig>,
  )
  const select = screen.getByRole('combobox', { name: 'Filter by agent type' })
  await expect.element(select).toBeVisible()
  // Settled conversations are not listed on the phone, so their type is not offered.
  expect(
    [...(select.element() as HTMLSelectElement).options].map((option) => option.text),
  ).toEqual(['All agents', 'Content Agent', 'Task'])

  await userEvent.selectOptions(select, 'task')
  await expect
    .element(screen.getByRole('combobox', { name: 'Filter by agent type: Task' }))
    .toBeVisible()
  await expect
    .element(screen.getByRole('list', { name: 'Pinned' }))
    .not.toBeInTheDocument()
  expect(
    rowTitles(screen.getByRole('list', { name: 'Conversations' }).element()),
  ).toEqual(['Fix the build', 'Tidy tests'])

  await userEvent.selectOptions(
    screen.getByRole('combobox', { name: 'Filter by agent type: Task' }),
    '',
  )
  await expect.element(screen.getByRole('list', { name: 'Pinned' })).toBeVisible()
})

const pressAndHold = async (element: Element): Promise<void> => {
  const bounds = element.getBoundingClientRect()
  const at = {
    bubbles: true,
    pointerId: 1,
    pointerType: 'touch',
    clientX: bounds.left + 20,
    clientY: bounds.top + 20,
  }
  element.dispatchEvent(new PointerEvent('pointerdown', at))
  await new Promise((resolve) => setTimeout(resolve, 650))
  element.dispatchEvent(new PointerEvent('pointerup', at))
  // The click that ends a long press must not open the conversation.
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

test('a long press opens actions that pin and unpin a conversation', async () => {
  window.location.hash = '#/'
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <Harness />
    </SWRConfig>,
  )
  const row = screen.getByRole('link', { name: /Tidy tests/ })
  await expect.element(row).toBeVisible()
  await pressAndHold(row.element())
  expect(window.location.hash).toBe('#/')

  const sheet = screen.getByRole('dialog', { name: 'Tidy tests' })
  await expect.element(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'Pin' }).click()
  await expect.element(sheet).not.toBeInTheDocument()
  expect(inboxCalls).toEqual([{ id: 'c', action: 'pin' }])
  await expect
    .poll(() => rowTitles(screen.getByRole('list', { name: 'Pinned' }).element()))
    .toEqual(['Launch post', 'Tidy tests'])

  await pressAndHold(screen.getByRole('link', { name: /Tidy tests/ }).element())
  await screen
    .getByRole('dialog', { name: 'Tidy tests' })
    .getByRole('button', { name: 'Unpin' })
    .click()
  expect(inboxCalls.at(-1)).toEqual({ id: 'c', action: 'unpin' })
  await expect
    .poll(() => rowTitles(screen.getByRole('list', { name: 'Pinned' }).element()))
    .toEqual(['Launch post'])
})

test('the open conversation pins and unpins from its header', async () => {
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <PhoneConversation projectId='p1' conversationId='a' />
    </SWRConfig>,
  )
  const pin = screen.getByRole('button', { name: 'Pin conversation' })
  await expect.element(pin).toBeVisible()
  await expect.element(pin).toHaveAttribute('aria-pressed', 'false')
  await pin.click()
  await expect
    .element(screen.getByRole('button', { name: 'Unpin conversation' }))
    .toBeVisible()
  expect(inboxCalls).toContainEqual({ id: 'a', action: 'pin' })
  await screen.getByRole('button', { name: 'Unpin conversation' }).click()
  await expect
    .element(screen.getByRole('button', { name: 'Pin conversation' }))
    .toBeVisible()
  expect(inboxCalls.at(-1)).toEqual({ id: 'a', action: 'unpin' })
})
