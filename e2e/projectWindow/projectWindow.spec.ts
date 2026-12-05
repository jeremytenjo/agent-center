import { expect, test } from '@playwright/test'

import { launchApp } from '../fixtures/launchApp/launchApp'

test('opens the project given with --project in its own window', async () => {
  const { launched } = await launchApp()
  try {
    const health = await fetch(`${launched.serverUrl}/api/health`)
    expect(health.ok).toBe(true)
    const projectName = launched.project.root.split('/').at(-1) ?? ''
    await expect(
      launched.window
        .getByRole('navigation', { name: 'Breadcrumb' })
        .getByText(projectName),
    ).toBeVisible()
  } finally {
    await launched.close()
  }
})

test('restores the active dock section before workspace capability requests return', async () => {
  const { launched } = await launchApp()
  const page = launched.window
  try {
    const files = page.getByRole('tab', { name: 'Files', exact: true })
    await files.click()
    await expect(page.getByRole('button', { name: 'package.json' })).toBeVisible()
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const layout = await window.agentCenterDesktop?.loadLayout('sections')
          return JSON.stringify(layout)
        }),
      )
      .toContain('"activeView":"files"')

    let release = () => {}
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(
      /\/api\/(project\/workspaces|electron-preview)(\?|$)/,
      async (route) => {
        await pending
        await route.continue()
      },
    )
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(files).toHaveAttribute('aria-selected', 'true')
    } finally {
      release()
    }
    await expect(page.getByRole('button', { name: 'package.json' })).toBeVisible()
  } finally {
    await launched.close()
  }
})
