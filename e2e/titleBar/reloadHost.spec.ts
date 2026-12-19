import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { launchApp } from '../fixtures/launchApp/launchApp'

test('Reload from the title bar menu restarts Agent Center and brings the project back', async () => {
  test.skip(process.platform !== 'darwin', 'The desktop title bar is shown on macOS.')
  const { launched } = await launchApp()
  try {
    const buildState = await launched.app.evaluate(({ app, Menu }) => {
      const calls: string[] = []
      Object.assign(globalThis, { restartCalls: calls })
      // Record the restart instead of quitting the app under test.
      app.relaunch = () => {
        calls.push('relaunch')
      }
      app.exit = (code?: number) => {
        calls.push(`exit ${code ?? 0}`)
      }
      Menu.prototype.popup = function (options) {
        const reload = this.items.find((item) => item.label === 'Reload')
        reload?.click(reload, options?.window, {})
      }
      return app.getPath('userData')
    })

    await launched.window
      .getByRole('button', { name: 'More actions', exact: true })
      .click()
    await expect
      .poll(() =>
        launched.app.evaluate(
          () => (globalThis as unknown as { restartCalls: string[] }).restartCalls,
        ),
      )
      .toEqual(['relaunch', 'exit 0'])
    const saved = JSON.parse(
      await readFile(join(buildState, 'reload-windows.json'), 'utf8'),
    ) as { projects: string[] }
    expect(saved.projects).toEqual([launched.project.root])
  } finally {
    await launched.close()
  }
})
