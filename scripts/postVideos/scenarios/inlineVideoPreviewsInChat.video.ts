import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('inline video previews in agent chat', async () => {
  const clipDir = await mkdtemp(join(tmpdir(), 'demo-chat-video-'))
  const clipPath = join(clipDir, 'storefront-checkout-clip.mp4')
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1280x720:rate=30:duration=4',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    clipPath,
  ])

  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'checkout clip',
        title: 'Review checkout animation',
        reply:
          'Watched the clip — the button transition is smooth, and the cart drawer settles cleanly without a layout jump.',
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-28-inline-video-previews-in-chat',
      fileName: 'raw-inline-video-previews.mp4',
      setup: async ({ page }) => {
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        const back = rail.getByRole('button', { name: 'Back to agent conversations' })
        const newAgent = rail.getByRole('button', { name: 'New Agent' }).first()
        await back.or(newAgent).first().waitFor({ timeout: 30_000 })
        if (await back.isVisible()) await back.click()
        await newAgent.click()

        const fileInput = rail.locator('input[type="file"]').first()
        await fileInput.setInputFiles(clipPath)
        const composer = rail.getByRole('textbox', {
          name: /^Message (a new|this) agent/,
        })
        await composer.fill('Check the animation in this checkout clip')
        await composer.press('Enter')
        await page
          .getByRole('button', { name: 'Play video storefront-checkout-clip.mp4' })
          .first()
          .waitFor({ timeout: 30_000 })
        await page
          .getByText(/button transition is smooth/)
          .first()
          .waitFor({ timeout: 30_000 })
        await page.waitForTimeout(600)
      },
      scenario: async ({ page, demo }) => {
        const playBtn = page
          .getByRole('button', { name: 'Play video storefront-checkout-clip.mp4' })
          .first()
        await demo.pause(1800)

        // Beat 2: click the inline video preview to play it in the modal player.
        await demo.click(playBtn)
        const closeBtn = page.getByRole('button', { name: 'Close preview' })
        await closeBtn.waitFor({ timeout: 10_000 })
        await demo.pause(3500)

        // Beat 3: close the preview back to the thread.
        await demo.click(closeBtn)
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
    await rm(clipDir, { recursive: true, force: true })
  }
})
