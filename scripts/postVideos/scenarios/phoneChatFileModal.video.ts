import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('preview chat file links in a modal on phones', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'checkout files',
        title: 'Review checkout assets',
        reply: [
          'Here are the updated storefront checkout files:',
          '',
          '- `docs/checkout-wireframe.png`',
          '- `docs/checkout-notes.md`',
        ].join('\n'),
      },
    ],
  })
  try {
    // Stage a fictional wireframe image and markdown notes inside the temp project.
    const docsDir = join(launched.project.root, 'docs')
    await mkdir(docsDir, { recursive: true })
    const imgPath = join(docsDir, 'checkout-wireframe.png')
    const mdPath = join(docsDir, 'checkout-notes.md')
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=720x960:duration=0.1',
      '-frames:v',
      '1',
      imgPath,
    ])
    await writeFile(
      mdPath,
      [
        '# Storefront checkout notes',
        '',
        '- One-page checkout with saved shipping addresses',
        '- Inline promo code validation without page reload',
        '- Instant order summary update when shipping changes',
      ].join('\n'),
      'utf8',
    )

    await recordPostVideo({
      launched,
      phone: true,
      post: '2026-12-28-chat-file-previews-on-phones',
      fileName: 'raw-phone-chat-file-modal.mp4',
      setup: async ({ page }) => {
        const back = page.getByRole('button', { name: 'Back to agent conversations' })
        const newAgent = page.getByRole('button', { name: 'New Agent' }).first()
        await back.or(newAgent).first().waitFor({ timeout: 30_000 })
        if (await back.isVisible()) await back.click()
        await newAgent.click()

        const composer = page.getByRole('textbox', {
          name: /^Message (a new|this) agent/,
        })
        await composer.waitFor({ timeout: 15_000 })
        await composer.fill('Share the checkout files for review')
        await composer.press('Enter')
        await page
          .getByRole('button', { name: /docs\/checkout-wireframe\.png/ })
          .waitFor({ timeout: 30_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1300)

        // Beat 1: tap the image file link to preview it in a modal right over chat.
        await demo.click(
          page.getByRole('button', { name: /docs\/checkout-wireframe\.png/ }),
        )
        const dialog = page.getByRole('dialog')
        await dialog.waitFor({ timeout: 10_000 })
        await demo.pause(2200)
        await demo.click(dialog.getByRole('button', { name: /Close/i }).first())
        await demo.pause(900)

        // Beat 2: tap the markdown file link to open it in the inline editor modal.
        await demo.click(page.getByRole('button', { name: /docs\/checkout-notes\.md/ }))
        await dialog.waitFor({ timeout: 10_000 })
        await page
          .getByText(/One-page checkout/)
          .first()
          .waitFor({ timeout: 10_000 })
        await demo.pause(2400)
      },
    })
  } finally {
    await launched.close()
  }
})
