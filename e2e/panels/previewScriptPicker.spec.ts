import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { freePort } from '../fixtures/freePort/freePort'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

// A dev server that answers on the preview port.
const server = `import { createServer } from 'node:http'
createServer((request, response) => {
  response.setHeader('content-type', 'text/html')
  response.end('<title>E2E preview</title><h1>Picked dev server</h1>')
}).listen(Number(process.env.PORT), '127.0.0.1')
`

test.describe('choosing the dev command from the preview', () => {
  let launched: LaunchedApp
  let port: number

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
            scripts: { build: 'node -e ""', dev: 'node server.mjs' },
          }),
          // A preview port but no npm script: the preview cannot start yet.
          'agent-center.config.ts': `export default { features: { path: 'features' }, preview: { port: ${port} } }\n`,
        },
      })
    ).launched
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('picking a script saves it to the config and starts the preview', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Browser', exact: true }).click()
    await expect(window.getByText('Set up the browser preview')).toBeVisible()
    await expect(
      window.getByRole('button', { name: 'Open project settings' }),
    ).toBeVisible()
    await expect(window.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(
      0,
    )

    const picker = window.getByRole('combobox', { name: 'Dev command' })
    await expect(picker).toContainText('dev')
    await window.getByRole('button', { name: 'Save and start' }).click()

    await expect((await preview()).getByRole('heading')).toHaveText('Picked dev server')
    const config = await readFile(
      join(launched.project.root, 'agent-center.config.ts'),
      'utf8',
    )
    expect(config).toContain('npmScript: "dev"')
    expect(config).toContain(`port: ${port}`)
  })
})
