import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { SwipeActionRow } from '../../src/components/ui/SwipeActionRow/SwipeActionRow'

function touch(target: Element, type: string, x: number) {
  const point = new Touch({ identifier: 1, target, clientX: x, clientY: 100 })
  target.dispatchEvent(
    new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      touches: type === 'touchend' ? [] : [point],
      changedTouches: [point],
    }),
  )
}

test('the action color fills in with the drag and is complete when a release fires', async () => {
  const onSwipe = vi.fn()
  const screen = await render(
    <SwipeActionRow enabled label='Archive' icon={null} onSwipe={onSwipe}>
      <p>Row</p>
    </SwipeActionRow>,
  )
  const row = screen.getByText('Row').element()
  const fill = () => screen.container.querySelector<HTMLElement>('[data-swipe-progress]')!

  expect(fill().dataset.swipeProgress).toBe('0.00')
  touch(row, 'touchstart', 300)
  touch(row, 'touchmove', 280)
  touch(row, 'touchmove', 262)
  await expect.poll(() => fill().dataset.swipeProgress).toBe('0.50')
  await expect.poll(() => Number(fill().style.opacity)).toBeCloseTo(0.5)

  touch(row, 'touchmove', 200)
  await expect.poll(() => fill().dataset.swipeProgress).toBe('1.00')
  touch(row, 'touchend', 200)
  expect(onSwipe).toHaveBeenCalledOnce()
  await expect.poll(() => fill().dataset.swipeProgress).toBe('0.00')
})
