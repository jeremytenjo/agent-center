import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'
import { stageProjectList } from '../utils/stageProjectList/stageProjectList'

test('running and unread counts on project cards', async () => {
  const { launched } = await launchDemoApp({})
  try {
    await stageProjectList({
      app: launched.app,
      projects: [
        {
          name: 'storefront',
          path: '~/Dev/storefront',
          pinned: true,
          runningCount: 2,
          unreadCount: 1,
        },
        {
          name: 'mobile-app',
          path: '~/Dev/mobile-app',
          runningCount: 1,
        },
        {
          name: 'docs-site',
          path: '~/Dev/docs-site',
          unreadCount: 3,
        },
        {
          name: 'billing-service',
          path: '~/Dev/billing-service',
        },
      ],
    })
    await recordPostVideo({
      launched,
      post: '2026-12-28-running-and-unread-counts-on-project-cards',
      fileName: 'raw-project-card-counts.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/projects'
        })
        await page.getByText('billing-service').first().waitFor({ timeout: 20_000 })
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1800)
        // Hover across the active project cards so the viewer sees the running
        // border, running count, and unread badges clearly.
        await demo.moveTo(page.getByText('storefront').first(), { x: 140, y: 20 })
        await demo.pause(2400)
        await demo.moveTo(page.getByText('mobile-app').first(), { x: 140, y: 20 })
        await demo.pause(2200)
        await demo.moveTo(page.getByText('docs-site').first(), { x: 140, y: 20 })
        await demo.pause(2200)
      },
    })
  } finally {
    await launched.close()
  }
})
