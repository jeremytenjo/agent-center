import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

test.describe('Source Code panel', () => {
  let launched: LaunchedApp
  const git = (args: string[]) =>
    execFileSync('git', args, { cwd: launched.project.root, encoding: 'utf8' }).trim()
  const changes = () =>
    launched.window.getByRole('region', { name: 'Source control' }).getByRole('listitem')

  test.beforeAll(async () => {
    launched = (await launchApp({ files: { 'src/notes.md': '# Notes\n\nfirst line\n' } }))
      .launched
    await launched.window.getByRole('tab', { name: 'Source Code', exact: true }).click()
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('starts clean, and shows a file changed outside the app with its diff', async () => {
    await expect(changes()).toHaveCount(0)
    // An agent or terminal edits the file.
    await writeFile(
      join(launched.project.root, 'src', 'notes.md'),
      '# Notes\n\nfirst line\nadded by an agent\n',
    )
    await expect(changes()).toHaveCount(1)
    const row = changes().getByRole('button', { name: /notes\.md/ })
    await expect(row).toContainText('M')
    await row.click()
    await expect(
      launched.window.getByText('added by an agent', { exact: true }).first(),
    ).toBeVisible()
  })

  test('commits the changes with the written message', async () => {
    const window = launched.window
    const panel = window.getByRole('region', { name: 'Source control' })
    await panel.getByRole('textbox', { name: 'Commit message' }).fill('Add an agent note')
    await panel.getByRole('button', { name: /^Commit 1 file/ }).click()
    await expect(changes()).toHaveCount(0)
    expect(git(['log', '-1', '--format=%s'])).toBe('Add an agent note')
    expect(git(['status', '--porcelain'])).toBe('')
  })

  test('discarding restores the committed file', async () => {
    const file = join(launched.project.root, 'src', 'notes.md')
    const committed = await readFile(file, 'utf8')
    await writeFile(file, 'scribbles\n')
    await expect(changes()).toHaveCount(1)
    const window = launched.window
    await window
      .getByRole('region', { name: 'Source control' })
      .getByRole('button', { name: 'Discard all changes' })
      .click()
    const confirm = window.getByRole('alertdialog').or(window.getByRole('dialog'))
    await confirm.getByRole('button', { name: /discard/i }).click()
    await expect(changes()).toHaveCount(0)
    await expect.poll(() => readFile(file, 'utf8')).toBe(committed)
  })
})
