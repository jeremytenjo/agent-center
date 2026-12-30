import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { chromium, test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const DIAGRAM_HTML = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      body {
        margin: 0;
        width: 960px;
        height: 520px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, #131822 0%, #1c2433 100%);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
        color: #f3f6f9;
      }
      .canvas {
        width: 880px;
        padding: 36px 40px;
        border-radius: 20px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.1);
      }
      .eyebrow {
        font-size: 13px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: #7dd3fc;
        margin-bottom: 8px;
        font-weight: 600;
      }
      h1 {
        margin: 0 0 28px;
        font-size: 26px;
        font-weight: 600;
      }
      .flow {
        display: grid;
        grid-template-columns: 1fr 48px 1fr 48px 1fr;
        align-items: center;
        gap: 8px;
      }
      .card {
        padding: 20px;
        border-radius: 14px;
        background: #0f141d;
        border: 1px solid rgba(148, 163, 184, 0.2);
      }
      .card strong {
        display: block;
        font-size: 16px;
        margin-bottom: 6px;
        color: #fff;
      }
      .card span {
        font-size: 13px;
        color: #94a3b8;
        line-height: 1.4;
      }
      .arrow {
        text-align: center;
        font-size: 24px;
        color: #38bdf8;
      }
      .pill {
        display: inline-block;
        margin-top: 12px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: rgba(56, 189, 248, 0.15);
        color: #7dd3fc;
      }
    </style>
  </head>
  <body>
    <div class="canvas">
      <div class="eyebrow">Storefront architecture</div>
      <h1>Express checkout flow</h1>
      <div class="flow">
        <div class="card">
          <strong>1. Cart summary</strong>
          <span>Line items, promo code, and live shipping estimate.</span>
          <div class="pill">POST /api/cart</div>
        </div>
        <div class="arrow">→</div>
        <div class="card">
          <strong>2. Payment intent</strong>
          <span>Tokenized card or Apple Pay with idempotency key.</span>
          <div class="pill">Stripe Intent</div>
        </div>
        <div class="arrow">→</div>
        <div class="card">
          <strong>3. Order receipt</strong>
          <span>Inventory reserved and confirmation email queued.</span>
          <div class="pill">201 Created</div>
        </div>
      </div>
    </div>
  </body>
</html>`

async function renderDiagramPng(filePath: string) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 520 } })
    await page.setContent(DIAGRAM_HTML)
    await page.screenshot({ path: filePath, type: 'png' })
  } finally {
    await browser.close()
  }
}

test('right-click to copy images from notes', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'hq/checkout-notes.md': [
        '---',
        'title: Checkout notes',
        '---',
        '',
        'Reference diagram for the new express checkout flow:',
        '',
        '![Express checkout flow diagram](./assets/checkout-flow.png)',
        '',
        'Double-check idempotency keys before rolling out to production.',
        '',
      ].join('\n'),
    },
  })
  try {
    await mkdir(join(launched.project.root, 'hq', 'assets'), { recursive: true })
    await renderDiagramPng(
      join(launched.project.root, 'hq', 'assets', 'checkout-flow.png'),
    )

    await recordPostVideo({
      launched,
      post: '2026-12-24-copy-images-from-notes',
      fileName: 'raw-copy-images-from-notes.mp4',
      setup: async ({ page }) => {
        await page.getByRole('tab', { name: 'HQ', exact: true }).click()
        const noteItem = page.getByText('Checkout notes', { exact: true }).first()
        await noteItem.waitFor({ timeout: 20_000 })
        await noteItem.click()
        const img = page.locator('img[alt="Express checkout flow diagram"]').first()
        await img.waitFor({ timeout: 15_000 })
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        const img = page.locator('img[alt="Express checkout flow diagram"]').first()
        await demo.pause(1300)

        // Beat 1: right-click the image in the note to open the Copy context menu.
        await demo.moveTo(img)
        await demo.pause(350)
        await img.click({ button: 'right' })
        const copyItem = page.getByRole('menuitem', { name: /Copy/i }).first()
        await copyItem.waitFor({ timeout: 10_000 })
        await demo.pause(1400)

        // Beat 2: click Copy so the image is copied to the clipboard and "Image copied" appears.
        await demo.click(copyItem)
        await page.getByText('Image copied').first().waitFor({ timeout: 10_000 })
        await demo.pause(1600)

        // Beat 3: paste the copied image straight into a chat composer to prove it is on the clipboard.
        const newAgent = page.getByRole('button', { name: 'New Agent' }).first()
        if (await newAgent.isVisible()) {
          await demo.click(newAgent)
          await demo.pause(500)
        }
        const composer = page.getByRole('textbox').first()
        await composer.waitFor({ timeout: 10_000 })
        await demo.click(composer)
        await demo.press('Meta+v')
        await demo.pause(2400)
      },
    })
  } finally {
    await launched.close()
  }
})
