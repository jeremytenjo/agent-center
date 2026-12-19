import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'
import { answerDialog, askedDialogs } from '../fixtures/managerTurns/managerTurns'

/**
 * Linking a portfolio website goes through the desktop host twice: a native
 * folder picker, then a native confirmation the host shows before the project
 * server changes anything.
 */
test.describe('portfolio publishing confirmation', () => {
  let launched: LaunchedApp
  let site: string

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
    site = join(launched.project.root, 'portfolio-site')
    await mkdir(site, { recursive: true })
    await writeFile(
      join(site, 'publishing.json'),
      JSON.stringify({
        siteUrl: 'https://portfolio.example.com',
        branch: 'main',
        contentRoot: 'content',
        collections: { posts: { route: '/blog', types: ['article'] } },
      }),
    )
    await launched.app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [folder],
      })) as unknown as typeof dialog.showOpenDialog
    }, site)
    await launched.window.evaluate(() => {
      window.location.hash = '#/settings/content-studio/portfolio'
    })
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('cancelling the confirmation links nothing', async () => {
    const window = launched.window
    await answerDialog({ launched, button: 0 })
    await window.getByRole('button', { name: 'Link folder' }).click()
    await expect.poll(() => askedDialogs(launched)).toEqual(['Link portfolio website?'])
    await expect(window.getByRole('button', { name: 'Link folder' })).toBeEnabled()
    await expect(window.getByText('No portfolio linked')).toBeVisible()
  })

  test('confirming links the folder, and Unlink asks again', async () => {
    const window = launched.window
    await answerDialog({ launched, button: 1 })
    await window.getByRole('button', { name: 'Link folder' }).click()
    const portfolio = window.getByRole('tabpanel', { name: 'Portfolio' })
    await expect(
      portfolio.getByRole('link', { name: 'portfolio.example.com' }),
    ).toBeVisible()
    await expect(portfolio).toContainText('portfolio-site')

    await answerDialog({ launched, button: 0 })
    await window.getByRole('button', { name: 'Unlink' }).click()
    await expect
      .poll(async () => (await askedDialogs(launched)).at(-1))
      .toBe('Disconnect publishing account?')
    await expect(window.getByRole('button', { name: 'Unlink' })).toBeEnabled()
    await expect(
      portfolio.getByRole('link', { name: 'portfolio.example.com' }),
    ).toBeVisible()

    await answerDialog({ launched, button: 1 })
    await window.getByRole('button', { name: 'Unlink' }).click()
    await expect(window.getByText('No portfolio linked')).toBeVisible()
  })
})
