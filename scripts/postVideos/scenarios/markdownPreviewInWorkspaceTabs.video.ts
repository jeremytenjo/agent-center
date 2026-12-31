import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('preview Markdown files right in workspace tabs', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'docs/release-notes.md': [
        '---',
        'title: Express checkout rollout',
        'owner: storefront-team',
        'status: draft',
        '---',
        '',
        '# Express checkout rollout',
        '',
        'Rolling out one-tap checkout to **25% of storefront traffic** this sprint.',
        '',
        '## Verification checklist',
        '',
        '- Confirm promo code `SPRING15` applies before tax.',
        '- Check shipping tier estimates for postal codes in Ontario.',
        '- Monitor payment intent errors for 48 hours before full rollout.',
        '',
        '> Note: Keep the legacy checkout route enabled as a fallback.',
        '',
      ].join('\n'),
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-24-markdown-preview-in-workspace-tabs',
      fileName: 'raw-markdown-preview-in-workspace-tabs.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          window.dispatchEvent(
            new CustomEvent('workspace-open-file', {
              detail: { path: 'docs/release-notes.md' },
            }),
          )
        })
        await page
          .locator('[title="docs/release-notes.md"]')
          .first()
          .waitFor({ timeout: 15_000 })
        await page.locator('.cm-content').first().waitFor({ timeout: 15_000 })
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        const mdTab = page.locator('[title="docs/release-notes.md"]').first()

        await demo.pause(1100)

        // Beat 1: right-click the Markdown tab and switch to rendered preview.
        await demo.moveTo(mdTab)
        await demo.pause(300)
        await mdTab.click({ button: 'right' })
        const showPreview = page.getByText('Show preview', { exact: true }).first()
        await showPreview.waitFor({ timeout: 10_000 })
        await demo.pause(900)
        await demo.click(showPreview)
        await page
          .getByRole('heading', { name: 'Express checkout rollout' })
          .first()
          .waitFor({ timeout: 10_000 })
        await demo.pause(1600)

        // Beat 2: switch back to source and make an unsaved edit in the editor.
        await demo.moveTo(mdTab)
        await demo.pause(300)
        await mdTab.click({ button: 'right' })
        const showSource = page.getByText('Show source', { exact: true }).first()
        await showSource.waitFor({ timeout: 10_000 })
        await demo.pause(800)
        await demo.click(showSource)
        const editorContent = page.locator('.cm-content').first()
        await editorContent.waitFor({ timeout: 10_000 })
        await demo.pause(600)

        await demo.click(editorContent)
        await page.keyboard.press('Meta+ArrowDown')
        await page.keyboard.press('Enter')
        await page.keyboard.type('- Confirm refund emails render in dark mode.', {
          delay: 28,
        })
        await demo.pause(800)

        // Beat 3: switch to preview again to show the unsaved edits notice.
        await demo.moveTo(mdTab)
        await demo.pause(300)
        await mdTab.click({ button: 'right' })
        await showPreview.waitFor({ timeout: 10_000 })
        await demo.pause(800)
        await demo.click(showPreview)
        await page
          .getByText('This preview shows the saved file. Save to see your latest edits.')
          .first()
          .waitFor({ timeout: 10_000 })
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
