import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('scheduled agents that live in git', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'scheduled-agents/nightly-checks/TASK.md':
        '# Nightly dependency & build check\n\nCheck outdated packages and run the smoke test suite.\n',
      'scheduled-agents/nightly-checks/schedule.json': JSON.stringify(
        { title: 'Weekdays at 9:00', cron: '0 9 * * 1-5' },
        null,
        2,
      ),
    },
    replies: [
      {
        match: 'TASK.md',
        title: 'nightly-checks',
        reply:
          'Checked dependencies and ran the smoke tests — all 18 tests passed with 2 minor patch updates available.',
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-28-scheduled-agents-in-git',
      fileName: 'raw-scheduled-agents.mp4',
      setup: async ({ page }) => {
        // Trigger one completed run so the Scheduled filter has an unread run.
        await launched.api({
          path: '/api/scheduled-agents/nightly-checks/run',
          method: 'POST',
          body: {},
        })
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        const back = rail.getByRole('button', { name: 'Back to agent conversations' })
        const newAgent = rail.getByRole('button', { name: 'New Agent' }).first()
        await back.or(newAgent).first().waitFor({ timeout: 30_000 })
        if (await back.isVisible()) await back.click()
        await page.waitForTimeout(1500)
      },
      scenario: async ({ page, demo }) => {
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        await demo.pause(1200)

        // Beat 1: open the filter menu and switch to Scheduled agents.
        const filterBtn = rail.getByRole('button', { name: /^Filter conversations/ })
        await demo.click(filterBtn)
        await demo.pause(900)
        const scheduledItem = page.getByRole('menuitemradio', { name: /Scheduled/ })
        await demo.click(scheduledItem)
        await demo.pause(1300)

        // Beat 2: open the scheduled run to show the git-tracked schedule bar.
        const row = rail.getByText(/Nightly checks/i).first()
        await row.waitFor({ timeout: 10_000 })
        await demo.click(row)
        const bar = page.getByRole('region', { name: 'Schedule' })
        await bar.waitFor({ timeout: 10_000 })
        await demo.pause(1600)

        // Beat 3: trigger Run now from the schedule bar.
        const runNow = bar.getByRole('button', { name: 'Run now' })
        await demo.click(runNow)
        await page
          .getByText(/all 18 tests passed/)
          .first()
          .waitFor({ timeout: 30_000 })
        await demo.pause(2400)
      },
    })
  } finally {
    await launched.close()
  }
})
