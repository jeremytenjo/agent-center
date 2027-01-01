import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const UPLOAD_HTML = `<!doctype html>
<html>
<head>
  <title>Publish clip · Northfield Goods</title>
  <style>
    * { box-sizing: border-box; margin: 0 }
    body { font: 15px/1.5 -apple-system, system-ui, sans-serif; color: #1c1917; background: #fafaf9 }
    header { display: flex; justify-content: space-between; align-items: center; padding: 18px 36px; background: #fff; border-bottom: 1px solid #e7e5e4 }
    header b { font-size: 17px; letter-spacing: -0.01em }
    main { max-width: 680px; margin: 44px auto; padding: 0 24px }
    .card { background: #fff; border: 1px solid #e7e5e4; border-radius: 16px; padding: 28px }
    h1 { font-size: 24px; letter-spacing: -0.02em; margin-bottom: 8px }
    .muted { color: #78716c; margin-bottom: 22px }
    .drop { border: 1.5px dashed #d6d3d1; border-radius: 12px; padding: 30px; text-align: center; background: #fafaf9 }
    button { padding: 10px 20px; border-radius: 999px; border: 0; background: #1c1917; color: #fff; font: 600 14px/1 -apple-system, system-ui, sans-serif; cursor: pointer }
    .result { display: none; margin-top: 20px; padding: 16px 18px; border-radius: 12px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; text-align: left }
    .result.ready { display: flex; justify-content: space-between; align-items: center }
    .pill { font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px; background: #059669; color: #fff }
  </style>
</head>
<body>
  <header><b>Northfield Goods · Studio</b><span style="color:#78716c">Draft post</span></header>
  <main>
    <div class="card">
      <h1>Attach product demo</h1>
      <p class="muted">Select an MP4 clip to attach to your launch announcement.</p>
      <div class="drop">
        <button id="upload-btn" type="button" onclick="document.getElementById('file-input').click()">Choose video file</button>
        <input id="file-input" type="file" accept="video/mp4" style="display:none" />
        <div id="attached" class="result">
          <div>
            <div id="file-name" style="font-weight:600"></div>
            <div style="font-size:13px;color:#047857">Attached directly without native picker</div>
          </div>
          <span class="pill">Ready</span>
        </div>
      </div>
    </div>
  </main>
  <script>
    document.getElementById('file-input').addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0]
      if (!file) return
      document.getElementById('file-name').textContent = file.name
      document.getElementById('attached').classList.add('ready')
    })
  </script>
</body>
</html>`

test('upload files in the Browser panel without the native picker', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'ac-demo-upload-'))
  const clipPath = join(tempDir, 'linen-shirt-demo.mp4')
  await writeFile(clipPath, Buffer.from('demo mp4 payload for storefront upload'))

  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(UPLOAD_HTML)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const uploadUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`

  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'Attach the demo clip',
        title: 'Attach demo clip',
        browser: [
          { action: 'open_tab', url: uploadUrl, afterMs: 1800 },
          {
            action: 'upload_file',
            selector: '#upload-btn',
            paths: [clipPath],
            afterMs: 2200,
          },
        ],
        chunks: [
          'Attached linen-shirt-demo.mp4 directly through the Choose video file button — no native picker opened.',
        ],
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-31-upload-files-in-browser-panel-without-native-picker',
      fileName: 'raw-browser-upload-file.mp4',
      nativeViews: true,
      setup: async ({ page }) => {
        await page.getByRole('button', { name: 'New Agent' }).first().click()
        await page.waitForTimeout(1200)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(900)
        await demo.type('Attach the demo clip to the draft post')
        await demo.pause(500)
        await demo.press('Enter')
        await page
          .getByText(/no native picker opened/)
          .first()
          .waitFor({ timeout: 60_000 })
        await demo.pause(2600)
      },
    })
  } finally {
    await launched.close()
    server.close()
    await rm(tempDir, { recursive: true, force: true })
  }
})
