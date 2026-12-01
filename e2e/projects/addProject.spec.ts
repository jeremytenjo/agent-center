import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'
import { waitForProjectPage } from '../fixtures/waitForProjectPage/waitForProjectPage'

/** Makes the next "Open project" folder dialog in the app choose `directory`. */
async function chooseFolder(props: {
  launched: LaunchedApp
  directory: string
}): Promise<void> {
  await props.launched.app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [directory],
    })) as unknown as typeof dialog.showOpenDialog
  }, props.directory)
}

const listedProjects = async (props: { launched: LaunchedApp }): Promise<string[]> => {
  const userData = await props.launched.app.evaluate(({ app }) => app.getPath('userData'))
  const file = await readFile(join(userData, 'projects.json'), 'utf8').catch(() => '{}')
  return ((JSON.parse(file) as { projects?: { path: string }[] }).projects ?? []).map(
    (project) => project.path,
  )
}

test.describe('adding an existing project', () => {
  let launched: LaunchedApp
  let notGit: string

  test.beforeAll(async () => {
    launched = (await launchApp({ openProject: false })).launched
    notGit = await mkdtemp(join(tmpdir(), 'agent-center-e2e-not-git-'))
  })

  test.afterAll(async () => {
    await launched?.close()
    await rm(notGit, { recursive: true, force: true })
  })

  test('a folder that is not a Git repository is refused and not listed', async () => {
    await chooseFolder({ launched, directory: notGit })
    await launched.window.getByRole('button', { name: 'Add existing project' }).click()
    await expect(
      launched.window.getByText('Choose a Git project directory.'),
    ).toBeVisible()
    expect(await listedProjects({ launched })).not.toContain(notGit)
    // No project window opened for it.
    expect(
      launched.app.windows().filter((page) => /\/#\/(?!projects)/.test(page.url())),
    ).toHaveLength(0)
  })

  test('a Git project opens in its own window and joins the project list', async () => {
    await chooseFolder({ launched, directory: launched.project.root })
    await launched.window.getByRole('button', { name: 'Add existing project' }).click()
    const projectPage = (
      await waitForProjectPage({ pages: () => launched.app.windows(), screen: 'project' })
    ).page
    const projectName = launched.project.root.split('/').at(-1) ?? ''
    await expect(
      projectPage.getByRole('navigation', { name: 'Breadcrumb' }).getByText(projectName),
    ).toBeVisible()
    expect(await listedProjects({ launched })).toContain(launched.project.root)
    // Opening a project replaces the Projects window.
    await expect.poll(() => launched.window.isClosed()).toBe(true)
  })
})
