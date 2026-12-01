import { expect, test, type Page } from '@playwright/test'

import { freePort } from '../fixtures/freePort/freePort'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

// A dev server that reports the path it was asked for.
const server = `import { createServer } from 'node:http'
createServer((request, response) => {
  response.setHeader('content-type', 'text/html')
  response.end('<title>E2E preview</title><h1>Hello from ' + request.url + '</h1>')
}).listen(Number(process.env.PORT), '127.0.0.1')
`

test.describe('Browser panel', () => {
  let launched: LaunchedApp
  let port: number

  /** The preview's own web contents, which the panel shows. */
  const preview = async (): Promise<Page> => {
    let page: Page | undefined
    await expect
      .poll(() => {
        page = launched.app
          .windows()
          .find((candidate) => candidate.url().startsWith(`http://127.0.0.1:${port}/`))
        return Boolean(page)
      })
      .toBe(true)
    return page!
  }

  test.beforeAll(async () => {
    port = (await freePort()).port
    launched = (
      await launchApp({
        files: {
          'server.mjs': server,
          'package.json': JSON.stringify({
            name: 'e2e-project',
            private: true,
            scripts: { dev: 'node server.mjs' },
          }),
          'agent-center.config.ts': `export default { features: { path: 'features' }, preview: { npmScript: 'dev', port: ${port} } }\n`,
        },
      })
    ).launched
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('starts the configured dev server and shows its page', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Browser', exact: true }).click()
    const main = window.getByRole('tabpanel', { name: 'Main' })
    await expect(main.getByRole('combobox', { name: 'Content tab address' })).toHaveValue(
      `http://127.0.0.1:${port}/`,
    )
    await expect((await preview()).getByRole('heading')).toHaveText('Hello from /')
  })

  test('the dev server runs in place of the idle Terminal 1, not a second tab', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Terminal', exact: true }).click()
    await expect(window.getByRole('tab', { name: 'npm run dev' })).toBeVisible()
    await expect(window.getByRole('tab', { name: /^Terminal \d/ })).toHaveCount(0)
    // It started hidden; its output still begins on the first row once shown,
    // not below rows the shell added when the tab grew to its real size.
    const rows = window
      .locator('.xterm-rows')
      .filter({ visible: true })
      .locator(':scope > div')
    await expect(rows.first()).toContainText(/\S/)
  })

  test('the address bar navigates the preview, and Back returns', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Browser', exact: true }).click()
    const main = window.getByRole('tabpanel', { name: 'Main' })
    const address = main.getByRole('combobox', { name: 'Content tab address' })
    await address.fill(`http://127.0.0.1:${port}/about`)
    await address.press('Enter')
    const page = await preview()
    await expect(page.getByRole('heading')).toHaveText('Hello from /about')

    await main.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByRole('heading')).toHaveText('Hello from /')
    await expect(address).toHaveValue(`http://127.0.0.1:${port}/`)
  })
})
