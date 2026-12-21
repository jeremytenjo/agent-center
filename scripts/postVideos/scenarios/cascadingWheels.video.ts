import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { projectWheelDemo } from '../utils/projectWheelDemo/projectWheelDemo'
import { recordWheelVideo } from '../utils/recordWheelVideo/recordWheelVideo'

/** Fictional projects: enough for three wheels after the demo project. */
const projects = [
  'mobile-app',
  'docs-site',
  'billing-service',
  'design-system',
  'analytics-api',
  'marketing-site',
  'admin-portal',
  'search-indexer',
  'auth-service',
  'payments-sdk',
  'notifications-worker',
  'cli-tools',
  'data-pipeline',
  'onboarding-flow',
  'status-page',
  'help-center',
  'release-bot',
]

test('cascading project wheels', async () => {
  test.skip(process.platform !== 'darwin', 'The Project Wheel is a macOS feature.')
  const { launched } = await launchDemoApp()
  try {
    const wheel = await projectWheelDemo({ launched, projects })
    await recordWheelVideo({
      launched,
      wheel,
      post: '2026-12-19-cascading-project-wheels',
      fileName: 'cascading-project-wheels.mp4',
      // The second and third wheels open up and to the left of the first.
      focus: { x: -370, y: -160 },
      scenario: async ({ demo, openWheel, wheelClosed }) => {
        await demo.pause(1200)
        const { overlay, demo: wheelDemo } = await openWheel()
        const more = () => overlay.getByRole('menuitem', { name: /More projects/ })
        await wheelDemo.pause(1300)
        await wheelDemo.moveTo(more().first())
        await wheelDemo.pause(1800)
        await wheelDemo.moveTo(more().nth(1))
        await wheelDemo.pause(1800)
        await wheelDemo.moveTo(
          overlay.getByRole('menuitem', { name: 'help-center', exact: true }),
        )
        await wheelDemo.pause(1200)
        await wheelDemo.press('Tab')
        await wheelDemo.pause(700)
        await wheelDemo.press('Tab')
        await wheelDemo.pause(1100)
        await wheelDemo.click(
          overlay.getByRole('menuitem', { name: 'storefront', exact: true }),
        )
        await wheelClosed()
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
