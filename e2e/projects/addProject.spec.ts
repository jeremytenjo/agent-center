import { existsSync } from 'node:fs'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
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
  // The project list is shared user data; Electron's own folder is per build.
  const userData = await props.launched.app.evaluate(
    ({ app }) => process.env.AGENT_CENTER_USER_DATA || app.getPath('userData'),
  )
  const file = await readFile(join(userData, 'projects.json'), 'utf8').catch(() => '{}')
  return ((JSON.parse(file) as { projects?: { path: string }[] }).projects ?? []).map(
    (project) => project.path,
  )
}

test.describe('adding an existing project', () => {
  let launched: LaunchedApp
  let notGit: string

  test.beforeAll(async () => {
    launched = (
      await launchApp({ openProject: false, env: { AGENT_CENTER_SOURCE: '1' } })
    ).launched
    notGit = await mkdtemp(join(tmpdir(), 'agent-center-e2e-not-git-'))
  })

  test.afterAll(async () => {
    await launched?.close()
    await rm(notGit, { recursive: true, force: true })
  })

  test('a folder without Git is offered git init, and Cancel adds nothing', async () => {
    await chooseFolder({ launched, directory: notGit })
    await launched.window.getByRole('button', { name: 'Add existing project' }).click()
    const name = notGit.split('/').at(-1) ?? ''
    await expect(
      launched.window.getByText(`${name} isn’t a Git repository yet`),
    ).toBeVisible()
    await launched.window.getByRole('button', { name: 'Cancel' }).click()
    await expect(
      launched.window.getByText(`${name} isn’t a Git repository yet`),
    ).toBeHidden()
    expect(existsSync(join(notGit, '.git'))).toBe(false)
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
    // Opening a project leaves the Agent Center (Projects) window open.
    expect(launched.window.isClosed()).toBe(false)
  })
})

test('Initialize Git and open runs git init in the chosen folder and opens it', async () => {
  const { launched } = await launchApp({
    openProject: false,
    env: { AGENT_CENTER_SOURCE: '1' },
  })
  const folder = await realpath(
    await mkdtemp(join(tmpdir(), 'agent-center-e2e-init-git-')),
  )
  try {
    await chooseFolder({ launched, directory: folder })
    await launched.window.getByRole('button', { name: 'Add existing project' }).click()
    await launched.window.getByRole('button', { name: 'Initialize Git and open' }).click()
    await waitForProjectPage({ pages: () => launched.app.windows(), screen: 'project' })
    expect(existsSync(join(folder, '.git'))).toBe(true)
    expect(await listedProjects({ launched })).toContain(folder)
  } finally {
    await launched.close()
    await rm(folder, { recursive: true, force: true })
  }
})
