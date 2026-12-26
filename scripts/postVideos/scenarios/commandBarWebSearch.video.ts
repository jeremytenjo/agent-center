import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const MOCK_GOOGLE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>t3code - Google Search</title>
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #202124;
        color: #e8eaed;
      }
      header {
        display: flex;
        align-items: center;
        gap: 24px;
        padding: 18px 28px 14px;
        border-bottom: 1px solid #3c4043;
      }
      .logo {
        font-size: 22px;
        font-weight: 600;
        letter-spacing: -0.5px;
      }
      .search-box {
        flex: 0 1 520px;
        background: #303134;
        border: 1px solid #5f6368;
        border-radius: 24px;
        padding: 10px 18px;
        font-size: 14px;
        color: #e8eaed;
      }
      main {
        max-width: 680px;
        padding: 20px 28px 36px 124px;
      }
      .stats {
        color: #9aa0a6;
        font-size: 12px;
        margin-bottom: 18px;
      }
      .result {
        margin-bottom: 24px;
      }
      .cite {
        font-size: 12px;
        color: #bdc1c6;
        margin-bottom: 4px;
      }
      .title {
        font-size: 18px;
        color: #8ab4f8;
        margin: 0 0 6px;
        font-weight: 400;
      }
      .snippet {
        font-size: 13px;
        line-height: 1.5;
        color: #bdc1c6;
        margin: 0;
      }
    </style>
  </head>
  <body>
    <header>
      <div class="logo">Google</div>
      <div class="search-box">t3code</div>
    </header>
    <main>
      <div class="stats">Search results for t3code</div>
      <article class="result">
        <div class="cite">https://example.com › docs › t3code</div>
        <h2 class="title">t3code — Documentation &amp; Getting Started</h2>
        <p class="snippet">
          Overview, installation instructions, and configuration examples for running t3code in local development workspaces.
        </p>
      </article>
      <article class="result">
        <div class="cite">https://github.com › example › t3code</div>
        <h2 class="title">example/t3code: Type-safe developer tooling</h2>
        <p class="snippet">
          Open-source CLI and workspace utilities with release notes, issue tracker, and quickstart templates.
        </p>
      </article>
      <article class="result">
        <div class="cite">https://docs.example.org › guides › t3code-setup</div>
        <h2 class="title">Setting up t3code in a TypeScript project</h2>
        <p class="snippet">
          Step-by-step guide covering project setup, keyboard shortcuts, and preview server configuration.
        </p>
      </article>
    </main>
  </body>
</html>`

test('search Google from the command bar', async () => {
  const { launched } = await launchDemoApp({})
  try {
    // Serve a deterministic fictional Google search results page in the
    // preview browser partition so the recording never hits a live CAPTCHA or
    // exposes a real network IP.
    await launched.app.evaluate(async ({ net, session }, html) => {
      const previewSession = session.fromPartition('persist:agent-center-preview')
      previewSession.protocol.handle('https', (request) => {
        const url = new URL(request.url)
        if (url.hostname === 'www.google.com' && url.pathname === '/search') {
          return new Response(html, {
            headers: { 'content-type': 'text/html; charset=utf-8' },
          })
        }
        return net.fetch(request, { bypassCustomProtocolHandlers: true })
      })
    }, MOCK_GOOGLE_HTML)

    await recordPostVideo({
      launched,
      post: '2026-12-26-search-google-from-the-command-bar',
      fileName: 'command-bar-web-search.mp4',
      nativeViews: true,
      scenario: async ({ page, demo }) => {
        await demo.pause(900)
        await demo.press('Meta+k')
        const input = page.getByPlaceholder('Type a command, post, or tab…')
        await input.waitFor({ timeout: 10_000 })
        await demo.pause(600)
        await demo.type('t3code')
        const searchOption = page.getByRole('button', {
          name: /Search Google for/i,
        })
        await searchOption.waitFor({ timeout: 10_000 })
        await demo.pause(1400)
        await demo.click(searchOption)
        await page
          .getByText(/www\.google\.com/)
          .first()
          .waitFor({ timeout: 15_000 })
        await demo.pause(3500)
      },
    })
  } finally {
    await launched.close()
  }
})
