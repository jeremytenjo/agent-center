import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { SwipeableToast } from '../../src/components/ui/SwipeableToast/SwipeableToast'

const drag = async (element: HTMLElement, steps: number[]): Promise<void> => {
  const box = element.getBoundingClientRect()
  const y = box.top + box.height / 2
  const startX = box.left + 20
  const fire = (type: string, x: number): void => {
    element.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerId: 7,
        pointerType: 'touch',
        isPrimary: true,
        clientX: x,
        clientY: y,
      }),
    )
  }
  fire('pointerdown', startX)
  for (const dx of steps) {
    fire('pointermove', startX + dx)
    // Leave time between moves so the release does not read as a flick.
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  fire('pointerup', startX + (steps.at(-1) ?? 0))
}

const renderToast = async () => {
  const onDismiss = vi.fn()
  const screen = await render(
    <div style={{ width: 320 }}>
      <SwipeableToast onDismiss={onDismiss} className='w-[300px]'>
        Saved
      </SwipeableToast>
    </div>,
  )
  const toast = screen.getByRole('status').element() as HTMLElement
  return { onDismiss, toast }
}

test('the toast follows a swipe and slides out once it passes the threshold', async () => {
  const { onDismiss, toast } = await renderToast()
  await drag(toast, [10, 40, 80, 120, 160])
  expect(new DOMMatrix(getComputedStyle(toast).transform).m41).toBeGreaterThan(0)
  await vi.waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1))
})

test('a short swipe springs back without dismissing', async () => {
  const { onDismiss, toast } = await renderToast()
  await drag(toast, [10, 20, 30])
  await vi.waitFor(() => expect(getComputedStyle(toast).transform).toBe('none'))
  await new Promise((resolve) => setTimeout(resolve, 250))
  expect(onDismiss).not.toHaveBeenCalled()
})

test('a swipe to the left dismisses too', async () => {
  const { onDismiss, toast } = await renderToast()
  await drag(toast, [-10, -60, -120, -160])
  await vi.waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1))
})
