import type { Locator, Page } from '@playwright/test'

/** Mouse and keyboard moves paced for a viewer rather than a test. */
export function demoActions(props: { page: Page }) {
  const page = props.page
  const pointer = { x: 640, y: 420 }

  const moveTo = async (target: Locator, offset?: { x: number; y: number }) => {
    await target.scrollIntoViewIfNeeded()
    const box = await target.boundingBox()
    if (!box) throw new Error('The demo target is not visible.')
    const x = box.x + (offset?.x ?? box.width / 2)
    const y = box.y + (offset?.y ?? box.height / 2)
    const distance = Math.hypot(x - pointer.x, y - pointer.y)
    await page.mouse.move(x, y, { steps: Math.max(12, Math.round(distance / 14)) })
    pointer.x = x
    pointer.y = y
  }

  return {
    pause: (milliseconds: number) => page.waitForTimeout(milliseconds),
    moveTo,
    click: async (target: Locator, offset?: { x: number; y: number }) => {
      await moveTo(target, offset)
      await page.waitForTimeout(220)
      await page.mouse.down()
      await page.waitForTimeout(70)
      await page.mouse.up()
      await page.waitForTimeout(350)
    },
    type: async (text: string) => {
      await page.keyboard.type(text, { delay: 45 })
    },
    /** Drags a finger across the target with real touch events, for swipe actions. */
    swipe: async (target: Locator, distance: number) => {
      const box = await target.boundingBox()
      if (!box) throw new Error('The swipe target is not visible.')
      const session = await page.context().newCDPSession(page)
      const y = box.y + box.height / 2
      const startX = distance < 0 ? box.x + box.width * 0.8 : box.x + box.width * 0.2
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
        session.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
        })
      await touch('touchStart', startX)
      const steps = 16
      await Array.from({ length: steps }, (_, index) => index + 1).reduce(
        (previous, step) =>
          previous.then(async () => {
            await touch('touchMove', startX + (distance * step) / steps)
            await page.waitForTimeout(18)
          }),
        Promise.resolve(),
      )
      await touch('touchEnd', startX + distance)
      await session.detach()
      await page.waitForTimeout(400)
    },
    press: async (key: string) => {
      await page.keyboard.press(key)
      await page.waitForTimeout(300)
    },
  }
}
