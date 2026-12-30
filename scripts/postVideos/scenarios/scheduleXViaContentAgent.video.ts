import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const SCHEDULED_POST = `---
title: One-page storefront checkout
type: development-update
status: approved
id: 7a3f9c2e-51b4-4d8e-9c2a-61e4b8f0d319
schemaVersion: 1
createdAt: 2026-12-29T16:00:00.000Z
updatedAt: 2026-12-29T16:00:00.000Z
description: Faster one-page checkout with saved shipping addresses.
tags:
  - storefront
schedule:
  - destination: x
    account: x:@storefront_dev
    scheduledAt: 2027-01-04T14:00:00.000Z
    timeZone: America/Toronto
  - destination: portfolio
    scheduledAt: 2027-01-04T14:00:00.000Z
    timeZone: America/Toronto
---
Streamlined the storefront checkout into one page with saved shipping addresses.
`

test('schedule X posts through the Content Agent instead of the X API', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'content/posts/2026-12-29-one-page-storefront-checkout/index.md': SCHEDULED_POST,
      'content/accounts.json': JSON.stringify(
        {
          accounts: [
            {
              destination: 'x',
              handle: '@storefront_dev',
              mode: 'browser',
            },
          ],
        },
        null,
        2,
      ),
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-29-schedule-x-posts-through-the-content-agent',
      fileName: 'raw-schedule-x-content-agent.mp4',
      prepare: async ({ page }) => {
        await page.route(/\/api\/content\/publishing/, async (route) => {
          const req = route.request()
          const body = (req.postDataJSON?.() ?? {}) as Record<string, unknown>
          if (body.operation === 'catalog') {
            const resp = await route.fetch()
            const json = (await resp.json()) as Record<string, unknown>
            const existingAccounts = Array.isArray(json.accounts) ? json.accounts : []
            const hasX = existingAccounts.some(
              (a) => (a as Record<string, unknown>).destination === 'x',
            )
            const accounts = hasX
              ? existingAccounts
              : [
                  ...existingAccounts,
                  {
                    id: 'x-browser-storefront',
                    destination: 'x',
                    connected: true,
                    displayName: '@storefront_dev',
                    username: '@storefront_dev',
                    mode: 'browser',
                    scope: 'project',
                    selected: true,
                    connectedAt: '2026-12-29T12:00:00.000Z',
                  },
                ]
            const existingSchedules = Array.isArray(json.portfolioSchedules)
              ? json.portfolioSchedules
              : []
            const portfolioSchedules =
              existingSchedules.length > 0
                ? existingSchedules
                : [
                    {
                      id: 'sched-x-demo-1',
                      destination: 'x',
                      status: 'scheduled',
                      scheduledAt: '2027-01-04T14:00:00.000Z',
                      createdAt: '2026-12-29T12:00:00.000Z',
                    },
                    {
                      id: 'sched-portfolio-demo-1',
                      destination: 'portfolio',
                      status: 'scheduled',
                      scheduledAt: '2027-01-04T14:00:00.000Z',
                      createdAt: '2026-12-29T12:00:00.000Z',
                    },
                  ]
            return route.fulfill({
              status: resp.status(),
              json: {
                ...json,
                accounts,
                portfolioSchedules,
                portfolio: { configured: true, path: '/tmp/storefront-portfolio' },
              },
            })
          }
          return route.continue()
        })
      },
      setup: async ({ page }) => {
        await page.getByRole('tab', { name: 'Content Studio', exact: true }).click()
        await page.getByText('One-page storefront checkout').first().waitFor({
          timeout: 20_000,
        })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        // Beat 1: show the Planned schedule on the Posts home page.
        await demo.pause(2000)

        // Beat 2: open the post from the posts table and expand Publishing to show Scheduled agent publishes.
        await demo.click(page.getByText('One-page storefront checkout').last())
        const publishingToggle = page.getByText('Publishing', { exact: true }).first()
        await publishingToggle.waitFor({ timeout: 15_000 })
        await demo.click(publishingToggle)
        await page
          .getByText('Scheduled agent publishes')
          .first()
          .waitFor({ timeout: 15_000 })
        await demo.pause(2800)

        // Beat 3: scroll gently or hover the Twitter (X) schedule row.
        const xRow = page.getByText('Twitter (X)').first()
        await demo.moveTo(xRow)
        await demo.pause(2000)
      },
    })
  } finally {
    await launched.close()
  }
})
