import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import {
  ConversationThread,
  groupConversationItems,
} from '../../src/modules/conversations/ui/ConversationThread/ConversationThread'
import type { ConversationItem } from '../../src/modules/conversations/lib/useConversation/useConversation'

const replies: ConversationItem[] = Array.from({ length: 20 }, (_, index) => ({
  id: `reply-${index}`,
  type: 'agentMessage',
  text: `Reply ${index}`,
}))
const messages: ConversationItem[] = [
  { id: 'earlier', type: 'userMessage', text: 'Earlier prompt\n\nWith more details.' },
  ...replies.slice(0, 8),
  { id: 'latest', type: 'userMessage', text: 'Latest prompt' },
  ...replies.slice(8),
]

function Thread(props: { items: ConversationItem[]; compact: boolean }) {
  return (
    <ConversationThread
      compact={props.compact}
      className='h-80 w-80 overflow-y-auto'
      groups={groupConversationItems(props.items)}
      actions={{}}
    />
  )
}

test.each([true, false])(
  'each prompt sticks within its own turn in both scroll directions (compact: %s)',
  async (compact) => {
    const screen = await render(<Thread items={messages} compact={compact} />)
    const thread = screen.getByRole('region', { name: 'Conversation messages' }).element()
    const latest = document.getElementById('message-latest')!
    const earlier = document.getElementById('message-earlier')!
    const threadTop = thread.getBoundingClientRect().top

    expect(latest.getBoundingClientRect().top).toBeGreaterThan(threadTop)
    thread.scrollTop = 100
    await expect.poll(() => earlier.getBoundingClientRect().top).toBeCloseTo(threadTop, 0)
    const earlierFade = getComputedStyle(earlier.parentElement!, '::after')
    expect(earlierFade.backgroundImage).toContain('linear-gradient')

    // Even a taller previous prompt must be fully gone when the shorter next
    // prompt reaches the top.
    thread.scrollTop += latest.getBoundingClientRect().top - threadTop + 1
    await expect.poll(() => latest.getBoundingClientRect().top).toBeCloseTo(threadTop, 0)
    expect(earlier.getBoundingClientRect().bottom).toBeLessThanOrEqual(threadTop)

    thread.scrollTop = thread.scrollHeight
    await expect.poll(() => latest.getBoundingClientRect().top).toBeCloseTo(threadTop, 0)
    expect(earlier.getBoundingClientRect().bottom).toBeLessThan(threadTop)
    const fade = getComputedStyle(latest.parentElement!, '::after')
    expect(fade.backgroundImage).toContain('linear-gradient')
    expect(fade.pointerEvents).toBe('none')

    thread.scrollTop = 100
    await expect.poll(() => earlier.getBoundingClientRect().top).toBeCloseTo(threadTop, 0)
    expect(latest.getBoundingClientRect().top).toBeGreaterThan(threadTop)

    await screen.rerender(
      <Thread
        items={[
          ...messages,
          { id: 'new', type: 'userMessage', text: 'New prompt' },
          ...replies.map((reply) => ({ ...reply, id: `new-${reply.id}` })),
        ]}
        compact={compact}
      />,
    )
    thread.scrollTop = thread.scrollHeight
    const newest = document.getElementById('message-new')!
    await expect.poll(() => newest.getBoundingClientRect().top).toBeCloseTo(threadTop, 0)
    expect(latest.getBoundingClientRect().bottom).toBeLessThan(threadTop)
  },
)

test('a prompt that exceeds half the viewport scrolls normally', async () => {
  const screen = await render(
    <Thread
      items={[
        { id: 'long', type: 'userMessage', text: 'Long prompt. '.repeat(200) },
        ...replies,
      ]}
      compact
    />,
  )
  const thread = screen.getByRole('region', { name: 'Conversation messages' }).element()
  const message = document.getElementById('message-long')!
  expect(message.offsetHeight).toBeGreaterThan(thread.clientHeight / 2)
  thread.scrollTop = thread.scrollHeight
  await expect
    .poll(() => message.getBoundingClientRect().bottom)
    .toBeLessThan(thread.getBoundingClientRect().top)
})
