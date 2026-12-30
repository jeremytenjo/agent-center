import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('agents can ask Agent Center what it can do', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'schedule a post',
        title: 'How to schedule posts',
        tools: [
          {
            name: 'mcp__agent-center-guide__ask_agent_center',
            input: {
              question:
                'How do scheduled posts work in Content Studio, and what front matter fields do I need?',
            },
            result: [
              'Add a `schedule` array to the post `index.md` front matter with `{ destination, account, scheduledAt }` (ISO 8601 with offset).',
              '',
              'Sources:',
              '- src/modules/content/core/scheduling/schedulePost.ts',
              '- src/schemas/content.schema.ts',
              '- agent-center.config.ts',
            ].join('\n'),
            beforeMs: 500,
            afterMs: 1600,
          },
        ],
        reply:
          'Add a `schedule` list to your post `index.md` front matter with `destination`, `account`, and `scheduledAt` (ISO 8601). Agent Center queues each entry automatically at its scheduled time.\n\nChecked from `src/modules/content/core/scheduling/schedulePost.ts` and `src/schemas/content.schema.ts`.',
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-24-ask-agent-center-from-any-project',
      fileName: 'raw-ask-agent-center.mp4',
      setup: async ({ page }) => {
        const newAgent = page.getByRole('button', { name: 'New Agent' }).first()
        await newAgent.waitFor({ timeout: 20_000 })
        await newAgent.click()
        await page.waitForTimeout(1000)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1000)

        // Beat 1: ask a project agent how Agent Center schedules posts.
        await demo.type('How do I schedule a post in Agent Center?')
        await demo.pause(400)
        await demo.press('Enter')

        // Beat 2: wait for the ask_agent_center MCP tool call and grounded answer with source files.
        await page
          .getByText(/schedulePost\.ts/)
          .first()
          .waitFor({ timeout: 30_000 })
        await demo.pause(2400)

        // Beat 3: open AI Providers > Defaults to show the Ask Agent Center model and effort controls.
        await page.evaluate(() => {
          location.hash = '#/settings/models'
        })
        const guideModel = page.getByText('Ask Agent Center model').first()
        await guideModel.waitFor({ timeout: 15_000 })
        await demo.moveTo(guideModel)
        await demo.pause(2400)
      },
    })
  } finally {
    await launched.close()
  }
})
