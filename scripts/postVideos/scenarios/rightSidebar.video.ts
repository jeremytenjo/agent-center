import { test, type Locator, type Page } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

/** Drags a handle by `dx` points with a paced, visible pointer. */
async function drag(page: Page, handle: Locator, dx: number): Promise<void> {
  const box = await handle.boundingBox()
  if (!box) throw new Error('The drag handle is not visible.')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y, { steps: 20 })
  await page.waitForTimeout(250)
  await page.mouse.down()
  await page.mouse.move(x + dx, y, { steps: Math.max(20, Math.round(Math.abs(dx) / 8)) })
  await page.waitForTimeout(200)
  await page.mouse.up()
}

// The Browser's pages are native views the page screencast cannot capture, so
// this video shows Email in the sidebar and the rail, not a loaded website.
test('email beside a project and a collapsible rail', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-19-one-workspace-global-browser-right-sidebar-and-collapsible-rail',
      fileName: 'email-beside-a-project.mp4',
      prepare: async ({ page }) => fakeMailbox({ page, ...demoMailbox() }),
      setup: async ({ page }) => {
        await page.getByRole('navigation', { name: 'Root pages' }).waitFor()
        // Playwright's pointer starts at the corner; start it inside the window.
        await page.mouse.move(640, 420)
      },
      scenario: async ({ page, demo }) => {
        const rootPage = (name: string) =>
          page
            .getByRole('navigation', { name: 'Root pages' })
            .getByRole('button', { name, exact: true })
        await demo.pause(1200)
        await demo.click(rootPage('Email'))
        await page.getByText(demoThreadSubject).first().waitFor()
        await demo.pause(1300)
        await demo.click(page.getByText(demoThreadSubject).first())
        await page
          .getByText('Fixed both links. Are we good to ship at noon?')
          .last()
          .waitFor()
        await demo.pause(2000)
        await drag(
          page,
          page.getByRole('separator', { name: 'Resize the right sidebar' }),
          -160,
        )
        await demo.pause(1500)
        await drag(
          page,
          page.getByRole('separator', { name: 'Resize the agent sidebar' }).first(),
          -420,
        )
        await demo.pause(1600)
        await demo.click(page.getByRole('button', { name: 'Show the agent sidebar' }))
        await demo.pause(1600)
        await demo.click(rootPage('Email'))
        await demo.pause(1500)
      },
    })
  } finally {
    await launched.close()
  }
})
