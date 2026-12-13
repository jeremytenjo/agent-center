import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { launchApp } from '../fixtures/launchApp/launchApp'

test('running from the checkout is Agent Center Preview, with its own Electron state', async () => {
  const { launched } = await launchApp({ openProject: false })
  const { app, window } = launched
  try {
    const identity = await app.evaluate(({ app }) => ({
      name: app.getName(),
      state: app.getPath('userData'),
      shared: process.env.AGENT_CENTER_USER_DATA ?? '',
    }))
    expect(identity.name).toBe('Agent Center Preview')
    expect(identity.state).toBe(join(identity.shared, 'builds', 'dev'))
    expect(existsSync(identity.state)).toBe(true)
    await expect(window.getByTitle(/runs live from this checkout/)).toBeVisible()
  } finally {
    await launched.close()
  }
})
