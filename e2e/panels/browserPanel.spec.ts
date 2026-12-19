import { expect, test, type Page } from '@playwright/test'

import { freePort } from '../fixtures/freePort/freePort'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

// A dev server that reports the path it was asked for, and how many pages it served.
const server = `import { createServer } from 'node:http'
let served = 0
createServer((request, response) => {
  response.setHeader('content-type', 'text/html')
  if (request.url === '/favicon.ico') return response.end()
  served += 1
  response.end('<title>E2E preview</title><h1>Hello from ' + request.url + '</h1><p id="served">' + served + '</p>')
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
    await window.locator('[role=tab][data-tab-panel-id="terminal"]').click()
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

  /** Picks the item with this label from the next native menu the host shows. */
  const pickFromNextMenu = (label: string) =>
    launched.app.evaluate(({ Menu }, wanted) => {
      // Playwright cannot click a native menu item; select it from the menu
      // Electron actually builds.
      Menu.prototype.popup = function () {
        const item = this.items.find((candidate) => candidate.label === wanted)
        item?.click(item, undefined, {})
      }
    }, label)

  /**
   * Presses a key in the preview the way the keyboard does. Keys Playwright
   * sends over CDP skip the host's before-input-event, where app shortcuts are read.
   */
  const pressInPreview = (keyCode: string) =>
    launched.app.evaluate(
      ({ webContents }, { address, keyCode }) => {
        const contents = webContents
          .getAllWebContents()
          .find((candidate) => candidate.getURL().startsWith(address))
        if (!contents) throw new Error('No preview page.')
        for (const type of ['keyDown', 'keyUp'] as const)
          contents.sendInputEvent({ type, keyCode, modifiers: ['meta'] })
      },
      { address: `http://127.0.0.1:${port}/`, keyCode },
    )

  const previewZoom = () =>
    launched.app.evaluate(({ webContents }, address) => {
      const contents = webContents
        .getAllWebContents()
        .find((candidate) => candidate.getURL().startsWith(address))
      return contents?.getZoomLevel()
    }, `http://127.0.0.1:${port}/`)

  test('the page menu zooms the preview and opens it in the external browser', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Browser', exact: true }).click()
    const main = window.getByRole('tabpanel', { name: 'Main' })
    const menu = main.getByRole('button', { name: 'Page menu' })

    await pickFromNextMenu('Zoom In')
    await menu.click()
    await expect.poll(previewZoom).toBe(0.5)
    await pickFromNextMenu('Reset Zoom')
    await menu.click()
    await expect.poll(previewZoom).toBe(0)

    await launched.app.evaluate(({ shell }) => {
      const opened: string[] = []
      Object.assign(globalThis, { externalOpened: opened })
      shell.openExternal = async (url: string) => {
        opened.push(url)
      }
    })
    await pickFromNextMenu('Open in External Browser')
    await menu.click()
    await expect
      .poll(() =>
        launched.app.evaluate(
          () => (globalThis as unknown as { externalOpened: string[] }).externalOpened,
        ),
      )
      .toEqual([`http://127.0.0.1:${port}/`])
  })

  test('Reload reloads the preview, from the toolbar and from the page', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Browser', exact: true }).click()
    const main = window.getByRole('tabpanel', { name: 'Main' })
    const page = await preview()
    const served = async () => Number(await page.locator('#served').textContent())
    // Back may have shown a cached copy, so each reload only has to serve a newer page.
    const before = await served()
    await main.getByRole('button', { name: 'Reload' }).click()
    await expect.poll(served).toBeGreaterThan(before)

    // The preview keeps the keyboard focus; the host reads app shortcuts first.
    const reloaded = await served()
    await pressInPreview('R')
    await expect.poll(served).toBeGreaterThan(reloaded)
  })

  test('shortcuts pressed in the preview go back and focus the address bar', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Browser', exact: true }).click()
    const main = window.getByRole('tabpanel', { name: 'Main' })
    const address = main.getByRole('combobox', { name: 'Content tab address' })
    await address.fill(`http://127.0.0.1:${port}/shortcuts`)
    await address.press('Enter')
    const page = await preview()
    await expect(page.getByRole('heading')).toHaveText('Hello from /shortcuts')

    await pressInPreview('Left')
    await expect(page.getByRole('heading')).toHaveText('Hello from /')
    await pressInPreview('L')
    await expect(address).toBeFocused()
  })

  test('a page that opens a popup gets it as a Browser tab that keeps its opener', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Browser', exact: true }).click()
    const page = await preview()
    await page.evaluate(() => {
      globalThis.open('/popup')
    })
    let popup: Page | undefined
    await expect
      .poll(() => {
        popup = launched.app
          .windows()
          .find((candidate) => candidate.url() === `http://127.0.0.1:${port}/popup`)
        return Boolean(popup)
      })
      .toBe(true)
    await expect(popup!.getByRole('heading')).toHaveText('Hello from /popup')
    expect(await popup!.evaluate(() => globalThis.opener !== null)).toBe(true)
    await expect(
      window
        .getByRole('combobox', { name: 'Content tab address' })
        .filter({ visible: true }),
    ).toHaveValue(`http://127.0.0.1:${port}/popup`)
  })

  test('New Tab from the page menu adds a Browser tab', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Browser', exact: true }).click()
    const tabs = window.getByRole('tab', { name: /New tab/ })
    const before = await tabs.count()
    await pickFromNextMenu('New Tab')
    await window
      .getByRole('button', { name: 'Page menu' })
      .filter({ visible: true })
      .first()
      .click()
    await expect(tabs).toHaveCount(before + 1)
  })
})
