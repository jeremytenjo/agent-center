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

test('the action color fills in with the drag and the row slides out and collapses before firing', async () => {
  const onSwipe = vi.fn()
  const screen = await render(
    <div style={{ width: 320 }}>
      <SwipeActionRow enabled label='Archive' icon={null} onSwipe={onSwipe}>
        <p className='py-4'>Row</p>
      </SwipeActionRow>
    </div>,
  )
  const row = screen.getByText('Row').element()
  const container = () =>
    screen.container.querySelector<HTMLElement>('[data-swipe-state]')!
  const fill = () => screen.container.querySelector<HTMLElement>('[data-swipe-progress]')!

  expect(fill().dataset.swipeProgress).toBe('0.00')
  expect(container().dataset.swipeState).toBe('idle')
  touch(row, 'touchstart', 300)
  touch(row, 'touchmove', 280)
  touch(row, 'touchmove', 262)
  await expect.poll(() => fill().dataset.swipeProgress).toBe('0.50')
  await expect.poll(() => Number(fill().style.opacity)).toBeCloseTo(0.5)

  touch(row, 'touchmove', 200)
  await expect.poll(() => fill().dataset.swipeProgress).toBe('1.00')
  touch(row, 'touchend', 200)

  // Starts the slide-out exit before calling onSwipe.
  await expect.poll(() => container().dataset.swipeState).toBe('sliding')
  expect(onSwipe).not.toHaveBeenCalled()

  // Fires onSwipe once slide-out and collapse complete.
  await vi.waitFor(() => expect(onSwipe).toHaveBeenCalledOnce())
  // onSwipe fires as the exited state is set; React commits it on its next render.
  await expect.poll(() => container().dataset.swipeState).toBe('exited')
  expect(container().getBoundingClientRect().height).toBeLessThan(1)
})

test('a short swipe springs back without exiting or firing', async () => {
  const onSwipe = vi.fn()
  const screen = await render(
    <div style={{ width: 320 }}>
      <SwipeActionRow enabled label='Archive' icon={null} onSwipe={onSwipe}>
        <p className='py-4'>Row</p>
      </SwipeActionRow>
    </div>,
  )
  const row = screen.getByText('Row').element()
  const container = () =>
    screen.container.querySelector<HTMLElement>('[data-swipe-state]')!
  const fill = () => screen.container.querySelector<HTMLElement>('[data-swipe-progress]')!

  touch(row, 'touchstart', 300)
  touch(row, 'touchmove', 260)
  await expect.poll(() => Number(fill().dataset.swipeProgress)).toBeGreaterThan(0)
  touch(row, 'touchend', 260)

  await expect.poll(() => fill().dataset.swipeProgress).toBe('0.00')
  expect(container().dataset.swipeState).toBe('idle')
  expect(onSwipe).not.toHaveBeenCalled()
})

test('exitOnSwipe=false snaps back and fires immediately without collapsing', async () => {
  const onSwipe = vi.fn()
  const screen = await render(
    <div style={{ width: 320 }}>
      <SwipeActionRow
        enabled
        exitOnSwipe={false}
        label='Settle'
        icon={null}
        onSwipe={onSwipe}
      >
        <p className='py-4'>Running</p>
      </SwipeActionRow>
    </div>,
  )
  const row = screen.getByText('Running').element()
  const container = () =>
    screen.container.querySelector<HTMLElement>('[data-swipe-state]')!
  const fill = () => screen.container.querySelector<HTMLElement>('[data-swipe-progress]')!

  touch(row, 'touchstart', 300)
  touch(row, 'touchmove', 280)
  touch(row, 'touchmove', 200)
  await expect.poll(() => fill().dataset.swipeProgress).toBe('1.00')
  touch(row, 'touchend', 200)

  expect(onSwipe).toHaveBeenCalledOnce()
  expect(container().dataset.swipeState).toBe('idle')
  await expect.poll(() => fill().dataset.swipeProgress).toBe('0.00')
})

test('restores the row when an async swipe action fails and re-enables without unmounting', async () => {
  const onSwipe = vi.fn()
  const screen = await render(
    <div style={{ width: 320 }}>
      <SwipeActionRow enabled label='Archive' icon={null} onSwipe={onSwipe}>
        <p className='py-4'>Row</p>
      </SwipeActionRow>
    </div>,
  )
  const row = screen.getByText('Row').element()
  const container = () =>
    screen.container.querySelector<HTMLElement>('[data-swipe-state]')!
  const fill = () => screen.container.querySelector<HTMLElement>('[data-swipe-progress]')!

  touch(row, 'touchstart', 300)
  touch(row, 'touchmove', 280)
  touch(row, 'touchmove', 200)
  await expect.poll(() => fill().dataset.swipeProgress).toBe('1.00')
  touch(row, 'touchend', 200)
  await vi.waitFor(() => expect(onSwipe).toHaveBeenCalledOnce())

  // Simulate busy=true during request: stays collapsed rather than flashing back.
  await screen.rerender(
    <div style={{ width: 320 }}>
      <SwipeActionRow enabled={false} label='Archive' icon={null} onSwipe={onSwipe}>
        <p className='py-4'>Row</p>
      </SwipeActionRow>
    </div>,
  )
  expect(container().dataset.swipeState).toBe('exited')

  // Simulate request failure (busy=false while still mounted): restores the row.
  await screen.rerender(
    <div style={{ width: 320 }}>
      <SwipeActionRow enabled label='Archive' icon={null} onSwipe={onSwipe}>
        <p className='py-4'>Row</p>
      </SwipeActionRow>
    </div>,
  )
  await expect.poll(() => container().dataset.swipeState).toBe('idle')
  await expect.poll(() => container().getBoundingClientRect().height).toBeGreaterThan(20)
})
