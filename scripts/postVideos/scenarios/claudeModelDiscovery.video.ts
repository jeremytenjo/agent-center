import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const DISCOVERED_CLAUDE_MODELS = [
  {
    id: 'claude-sonnet-4-6',
    name: 'Claude Sonnet 4.6',
    description: 'Balanced coding and daily tasks (from Claude Code CLI)',
    efforts: ['low', 'medium', 'high'],
  },
  {
    id: 'claude-opus-4-6',
    name: 'Claude Opus 4.6',
    description: 'Deep reasoning and complex architecture (from Claude Code CLI)',
    efforts: ['low', 'medium', 'high', 'max'],
  },
  {
    id: 'claude-haiku-4-5',
    name: 'Claude Haiku 4.5',
    description: 'Fast lightweight edits and quick checks (from Claude Code CLI)',
    efforts: ['low', 'medium'],
  },
]

test('auto-discover Claude models from Claude Code', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-29-auto-discover-claude-models-from-claude-code',
      fileName: 'raw-claude-model-discovery.mp4',
      prepare: async ({ page }) => {
        await page.route(/\/api\/agent-models\/available/, async (route) => {
          return route.fulfill({
            json: {
              providers: {
                Claude: DISCOVERED_CLAUDE_MODELS,
              },
              errors: {},
            },
          })
        })
      },
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/settings/models'
        })
        await page
          .getByRole('button', { name: /Add model/i })
          .first()
          .waitFor({
            timeout: 20_000,
          })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1300)

        // Beat 1: click Add model to open the discovered models dropdown.
        await demo.click(page.getByRole('button', { name: /Add model/i }).first())
        await page.getByText('Claude Sonnet 4.6').first().waitFor({ timeout: 15_000 })
        await demo.pause(2000)

        // Beat 2: hover through the discovered Claude models and add Claude Sonnet 4.6.
        await demo.moveTo(page.getByText('Claude Opus 4.6').first())
        await demo.pause(900)
        await demo.click(page.getByText('Claude Sonnet 4.6').first())
        await demo.pause(2200)
      },
    })
  } finally {
    await launched.close()
  }
})
