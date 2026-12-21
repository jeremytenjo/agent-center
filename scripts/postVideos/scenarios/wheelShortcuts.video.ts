import { expect, test, type Page } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { projectWheelDemo } from '../utils/projectWheelDemo/projectWheelDemo'
import { recordWheelVideo } from '../utils/recordWheelVideo/recordWheelVideo'

test('global shortcuts in the project wheel', async () => {
  test.skip(process.platform !== 'darwin', 'The Project Wheel is a macOS feature.')
  const { launched } = await launchDemoApp()
  try {
    const wheel = await projectWheelDemo({
      launched,
      projects: [
        'mobile-app',
        'docs-site',
        'billing-service',
        'design-system',
        'analytics-api',
      ],
    })
    // The floating buttons open pages in the shared Agent Center window, so open
    // that window once and record it instead of the project window.
    const overlay = await wheel.openWheel()
    // The S key, so no button keeps the focus for the recording.
    await overlay.keyboard.press('s')
    let page: Page | undefined
    await expect
      .poll(
        () => {
          page = launched.app
            .windows()
            .find((candidate) => candidate.url().includes('#/settings'))
          return Boolean(page)
        },
        { timeout: 45_000 },
      )
      .toBe(true)
    await fakeMailbox({ page: page!, ...demoMailbox() })
    // Only the Agent Center window stays visible, so it is the one framed.
    await launched.app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows())
        if (!/#\/settings/.test(window.webContents.getURL())) window.hide()
    })
    await recordWheelVideo({
      launched,
      wheel,
      page: page!,
      post: '2026-12-20-global-shortcuts-in-the-project-wheel',
      fileName: 'project-wheel-shortcuts.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/settings/project-wheel'
        })
        await page.getByRole('tab', { name: 'Project Wheel' }).waitFor()
      },
      scenario: async ({ page, demo, openWheel, wheelClosed }) => {
        await demo.pause(1300)
        const { overlay, demo: wheelDemo } = await openWheel()
        const shortcuts = overlay.getByRole('group', { name: 'Agent Center pages' })
        await wheelDemo.pause(1000)
        await wheelDemo.moveTo(
          shortcuts.getByRole('button', { name: 'Personal Assistant', exact: true }),
        )
        await wheelDemo.pause(700)
        await wheelDemo.click(
          shortcuts.getByRole('button', { name: 'Email', exact: true }),
        )
        await wheelClosed()
        await page.getByText(demoThreadSubject).first().waitFor()
        await demo.pause(2200)
        await openWheel()
        await wheelDemo.pause(1400)
        await wheelDemo.press('b')
        await wheelClosed()
        await expect.poll(() => page.url()).toMatch(/#\/browser/)
        await demo.pause(2600)
      },
    })
  } finally {
    await launched.close()
  }
})
