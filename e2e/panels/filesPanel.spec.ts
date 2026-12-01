import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, test, type Locator } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

test.describe('Files panel', () => {
  let launched: LaunchedApp

  const editor = (): Locator =>
    launched.window.locator('.cm-content').filter({ visible: true })

  test.beforeAll(async () => {
    launched = (await launchApp({ files: { 'src/notes.md': '# Notes\n\nfirst line\n' } }))
      .launched
    await launched.window.getByRole('tab', { name: 'Files', exact: true }).click()
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('lists the project and expands a folder', async () => {
    const window = launched.window
    await expect(window.getByRole('button', { name: 'package.json' })).toBeVisible()
    await expect(
      window.getByRole('button', { name: '.agent-center (ignored by Git)' }),
    ).toBeVisible()
    await expect(
      window.getByRole('button', { name: 'notes.md', exact: true }),
    ).toHaveCount(0)
    await window.getByRole('button', { name: 'src', exact: true }).click()
    await expect(
      window.getByRole('button', { name: 'notes.md', exact: true }),
    ).toBeVisible()
  })

  test('opens a file, and saving an edit writes it to disk', async () => {
    const window = launched.window
    await window.getByRole('button', { name: 'notes.md', exact: true }).click()
    await expect(editor()).toContainText('first line')
    await editor().getByText('first line').click()
    await window.keyboard.press('End')
    await window.keyboard.type(' edited in the app')
    await expect(window.getByText('Unsaved')).toBeVisible()
    await window.keyboard.press('ControlOrMeta+s')
    await expect(window.getByText('Saved', { exact: true })).toBeVisible()
    await expect
      .poll(() => readFile(join(launched.project.root, 'src', 'notes.md'), 'utf8'))
      .toContain('first line edited in the app')
  })

  test('shows a change made outside the app in the open file', async () => {
    // Agents and terminals write files directly.
    await writeFile(
      join(launched.project.root, 'src', 'notes.md'),
      '# Notes\n\nrewritten by an agent\n',
    )
    await expect(editor()).toContainText('rewritten by an agent', { timeout: 20_000 })
  })

  test('shows a file created outside the app in the tree', async () => {
    const window = launched.window
    await window.getByRole('tab', { name: 'Files', exact: true }).click()
    // The editor shares the dock group; once it is hidden the tree is the one on screen.
    await expect(editor()).toHaveCount(0)
    const src = window.getByRole('button', { name: 'src', exact: true })
    if ((await src.getAttribute('aria-expanded')) !== 'true') await src.click()
    await expect(
      window.getByRole('button', { name: 'notes.md', exact: true }),
    ).toBeVisible()

    await writeFile(join(launched.project.root, 'src', 'created.md'), 'new\n')
    await expect(
      window.getByRole('button', { name: 'created.md', exact: true }),
    ).toBeVisible()
  })
})
