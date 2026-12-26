import { useState } from 'react'
import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { ScrollToBottomButton } from '../../src/components/ui/ScrollToBottomButton/ScrollToBottomButton'
import { useStickToBottom } from '../../src/utils/lib/useStickToBottom/useStickToBottom'

let grow: (() => void) | null = null

function Thread() {
  const [lines, setLines] = useState(['first reply'])
  grow = () => setLines((current) => [...current, `line ${current.length}`])
  // The message count never changes: the reply streams into one message.
  const scroll = useStickToBottom({ contentDeps: [1] })
  return (
    <div style={{ position: 'relative' }}>
      <div
        ref={scroll.ref}
        onScroll={scroll.onScroll}
        data-testid='thread'
        style={{ height: 200, overflowY: 'auto' }}
      >
        <div style={{ height: 400 }}>Earlier messages</div>
        <p>
          {lines.map((line) => (
            <span key={line} style={{ display: 'block', height: 40 }}>
              {line}
            </span>
          ))}
        </p>
      </div>
      <span>{scroll.atBottom ? 'following' : 'paused'}</span>
      <ScrollToBottomButton
        visible={!scroll.atBottom}
        progress={scroll.progress}
        onClick={scroll.scrollToLatest}
      />
    </div>
  )
}

const distanceFromBottom = (element: HTMLElement): number =>
  element.scrollHeight - element.scrollTop - element.clientHeight

test('text streaming into the last message keeps the thread at the bottom', async () => {
  const screen = await render(<Thread />)
  const thread = screen.getByTestId('thread').element() as HTMLElement
  await expect.poll(() => distanceFromBottom(thread)).toBeLessThan(2)
  for (let index = 0; index < 10; index += 1) grow?.()
  await expect.poll(() => thread.scrollHeight).toBeGreaterThan(800)
  await expect.poll(() => distanceFromBottom(thread)).toBeLessThan(2)
  await expect.element(screen.getByText('following')).toBeInTheDocument()
})

test('scrolling up pauses following until the reader returns to the bottom', async () => {
  const screen = await render(<Thread />)
  const thread = screen.getByTestId('thread').element() as HTMLElement
  await expect.poll(() => distanceFromBottom(thread)).toBeLessThan(2)
  thread.scrollTop = 0
  thread.dispatchEvent(new Event('scroll'))
  await expect.element(screen.getByText('paused')).toBeInTheDocument()
  for (let index = 0; index < 5; index += 1) grow?.()
  await expect.poll(() => thread.scrollHeight).toBeGreaterThan(600)
  expect(thread.scrollTop).toBe(0)
  thread.scrollTop = thread.scrollHeight
  thread.dispatchEvent(new Event('scroll'))
  await expect.element(screen.getByText('following')).toBeInTheDocument()
  grow?.()
  await expect.poll(() => distanceFromBottom(thread)).toBeLessThan(2)
})

test('the scroll button ring fills as the reader nears the bottom', async () => {
  const screen = await render(<Thread />)
  const thread = screen.getByTestId('thread').element() as HTMLElement
  await expect.poll(() => distanceFromBottom(thread)).toBeLessThan(2)
  // 440px of content in a 200px window: 240px of scroll range.
  thread.scrollTop = 0
  thread.dispatchEvent(new Event('scroll'))
  const ring = screen.getByTestId('scroll-progress-ring')
  await expect.element(ring).toHaveAttribute('data-progress', '0')
  thread.scrollTop = 120
  thread.dispatchEvent(new Event('scroll'))
  await expect.element(ring).toHaveAttribute('data-progress', '50')
})
