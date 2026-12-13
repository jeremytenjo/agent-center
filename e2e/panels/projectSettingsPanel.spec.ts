import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

test.describe('Project Settings panel', () => {
  let launched: LaunchedApp
  const config = () =>
    readFile(join(launched.project.root, 'agent-center.config.ts'), 'utf8')

  const openConfiguration = async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Project Settings', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Project settings' })).toBeVisible()
    const sections = window.getByRole('tablist', { name: 'Project settings sections' })
    await sections.getByRole('tab', { name: 'Project configuration' }).click()
  }

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('saving the project configuration writes agent-center.config.ts', async () => {
    await openConfiguration()
    const window = launched.window
    const save = window.getByRole('button', { name: 'Save project configuration' })
    await expect(save).toBeDisabled()
    await window.getByRole('textbox', { name: 'Npm script (optional)' }).fill('dev')
    await window.getByRole('spinbutton', { name: 'Port (optional)' }).fill('4321')
    await save.click()
    await expect(save).toBeDisabled()
    await expect.poll(config).toMatch(/npmScript: ['"]dev['"]/)
    expect(await config()).toMatch(/port: 4321/)
    // The features path it did not touch is kept.
    expect(await config()).toMatch(/path: ['"]features['"]/)

    await window.reload()
    await openConfiguration()
    await expect(
      window.getByRole('textbox', { name: 'Npm script (optional)' }),
    ).toHaveValue('dev')
    await expect(window.getByRole('spinbutton', { name: 'Port (optional)' })).toHaveValue(
      '4321',
    )
  })

  test('shows a config file change made outside the app', async () => {
    await openConfiguration()
    await writeFile(
      join(launched.project.root, 'agent-center.config.ts'),
      "export default { features: { path: 'features' }, preview: { npmScript: 'start', port: 4555 } }\n",
    )
    const window = launched.window
    await expect(
      window.getByRole('textbox', { name: 'Npm script (optional)' }),
    ).toHaveValue('start')
    await expect(window.getByRole('spinbutton', { name: 'Port (optional)' })).toHaveValue(
      '4555',
    )
  })
})
