import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { PullToRefresh } from '../../src/components/ui/PullToRefresh/PullToRefresh'

const touchAt = (target: Element, x: number, y: number): Touch =>
  new Touch({ identifier: 1, target, clientX: x, clientY: y })

/** Drags a finger from `from` to `to` (client coordinates) inside the list. */
function drag(target: Element, from: [number, number], to: [number, number]): void {
  const start = touchAt(target, ...from)
  target.dispatchEvent(
    new TouchEvent('touchstart', { touches: [start], bubbles: true, cancelable: true }),
  )
  const steps = 6
  for (let step = 1; step <= steps; step += 1) {
    const x = from[0] + ((to[0] - from[0]) * step) / steps
    const y = from[1] + ((to[1] - from[1]) * step) / steps
    target.dispatchEvent(
      new TouchEvent('touchmove', {
        touches: [touchAt(target, x, y)],
        bubbles: true,
        cancelable: true,
      }),
    )
  }
  target.dispatchEvent(
    new TouchEvent('touchend', { touches: [], bubbles: true, cancelable: true }),
  )
}

async function renderList(props: { enabled?: boolean; onRefresh: () => unknown }) {
  const screen = await render(
    <PullToRefresh
      enabled={props.enabled ?? true}
      onRefresh={props.onRefresh}
      label='Refreshing emails'
      className='h-64 w-80 overflow-y-auto'
    >
      <ul>
        {Array.from({ length: 40 }, (_, index) => (
          <li key={index} className='h-10'>
            Row {index}
          </li>
        ))}
      </ul>
    </PullToRefresh>,
  )
  await expect.element(screen.getByText('Row 0')).toBeInTheDocument()
  const row = screen.getByText('Row 0').element()
  const list = row.closest('ul')!.parentElement!
  return { screen, row, list }
}

test('pulling down from the top refreshes and holds the spinner until it settles', async () => {
  let settle!: () => void
  const onRefresh = vi.fn(() => new Promise<void>((resolve) => (settle = resolve)))
  const { screen, row } = await renderList({ onRefresh })

  drag(row, [100, 20], [100, 220])

  expect(onRefresh).toHaveBeenCalledTimes(1)
  await expect.element(screen.getByRole('status')).toHaveTextContent('Refreshing emails')
  settle()
  await expect.element(screen.getByRole('status')).toHaveTextContent('')
  const indicator = screen.getByTestId('pull-to-refresh-indicator').element()
  await vi.waitFor(() => expect((indicator as HTMLElement).style.height).toBe('0px'))
})

test('a short pull springs back without refreshing', async () => {
  const onRefresh = vi.fn()
  const { row } = await renderList({ onRefresh })
  drag(row, [100, 20], [100, 60])
  expect(onRefresh).not.toHaveBeenCalled()
})

test('pulling while scrolled down, swiping sideways or when disabled does not refresh', async () => {
  const onRefresh = vi.fn()
  const scrolled = await renderList({ onRefresh })
  scrolled.list.scrollTop = 120
  drag(scrolled.row, [100, 20], [100, 220])
  scrolled.list.scrollTop = 0
  drag(scrolled.row, [200, 20], [20, 40])
  expect(onRefresh).not.toHaveBeenCalled()
  await scrolled.screen.unmount()

  const disabled = await renderList({ enabled: false, onRefresh })
  drag(disabled.row, [100, 20], [100, 220])
  expect(onRefresh).not.toHaveBeenCalled()
  expect(disabled.screen.container.querySelector('[role="status"]')).toBeNull()
})
