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
