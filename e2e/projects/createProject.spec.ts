import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

import { launchApp } from '../fixtures/launchApp/launchApp'
import { waitForProjectPage } from '../fixtures/waitForProjectPage/waitForProjectPage'

const identity =
  '[user]\n name = Project Creation Test\n email = creation@example.invalid\n'

async function launchCreationApp() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'ac-create-project-')))
  const gitConfig = join(directory, 'gitconfig')
  const destination = join(directory, 'projects')
  await mkdir(destination)
  await writeFile(gitConfig, identity)
  const { launched } = await launchApp({
    openProject: false,
    env: {
      AGENT_CENTER_SOURCE: '1',
      GIT_CONFIG_GLOBAL: gitConfig,
      GIT_CONFIG_NOSYSTEM: '1',
    },
  })
  await launched.app.evaluate(({ app }, destination) => {
    app.setPath('documents', destination)
  }, destination)
  return {
    launched,
    directory,
    gitConfig,
    destination,
    close: async () => {
      await launched.close()
      await rm(directory, { recursive: true, force: true })
    },
  }
}

test('creation opens a blank workspace and provider setup brings the composer back', async () => {
  const fixture = await launchCreationApp()
  try {
    const { launched, directory } = fixture
    const destination = join(directory, 'chosen folder')
    await mkdir(destination)
    await launched.app.evaluate(({ dialog }, destination) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [destination],
      })) as unknown as typeof dialog.showOpenDialog
    }, destination)
    const page = launched.window
    await page
      .getByRole('searchbox', { name: 'Search projects' })
      .fill('different project')
    await page.getByRole('button', { name: 'Create project', exact: true }).click()
    const form = page.getByRole('dialog', { name: 'Create project' })
    await form.getByRole('button', { name: 'Choose folder' }).click()
    await expect(form.getByLabel('Location')).toHaveValue(destination)
    await form.getByLabel('Project name').fill('Trail Notes')
    await expect(
      form.getByText(join(destination, 'Trail Notes'), { exact: false }),
    ).toBeVisible()
    await form.getByRole('button', { name: 'Create project', exact: true }).click()

    const { page: project } = await waitForProjectPage({
      pages: () => launched.app.windows(),
    })
    await expect(project.getByText('No app to preview yet')).toBeVisible()
    await expect(project.getByText(/Project preview is unavailable/)).toHaveCount(0)
    const chat = project.getByRole('complementary', { name: 'Agent conversations' })
    await chat.getByRole('button', { name: 'Browse files' }).click()
    await expect(
      project.getByRole('tab', { name: 'Files', exact: true }),
    ).toHaveAttribute('aria-selected', 'true')
    // The provider steps are cards in the setup conversation: one click each.
    await chat.getByRole('button', { name: /A subscription/ }).click()
    await chat.getByRole('button', { name: /^Claude/ }).click()
    const claude = chat.getByRole('region', { name: 'Connect Claude' })
    await claude
      .getByRole('button', { name: /Signed in/ })
      .first()
      .click()
    await expect(claude).toBeHidden()
    const answered = chat.getByRole('list', { name: 'Answered questions' })
    await expect(answered).toContainText('A subscription')
    await expect(answered).toContainText('Claude')
    // With setup done, the assistant is handed the conversation and speaks first.
    await expect(chat.getByText(/^Setup is done\./)).toBeVisible()
    await expect(chat.getByRole('textbox', { name: 'Message this agent' })).toBeVisible()
    expect(await readFile(join(destination, 'Trail Notes', 'README.md'), 'utf8')).toBe(
      '# Trail Notes\n',
    )
    await writeFile(
      join(destination, 'Trail Notes', 'package.json'),
      JSON.stringify({ scripts: { dev: 'node server.mjs' } }),
    )
    await project.getByRole('tab', { name: 'Browser', exact: true }).click()
    await expect(project.getByText('Set up the browser preview')).toBeVisible()
    await expect(project.getByRole('combobox', { name: 'Dev command' })).toContainText(
      'dev',
    )
  } finally {
    await fixture.close()
  }
})

test('creation explains invalid destinations and resumes a failed first commit', async () => {
  const fixture = await launchCreationApp()
  try {
    const { launched, directory, destination, gitConfig } = fixture
    const page = launched.window
    await mkdir(join(destination, 'Existing'))
    await page.getByRole('button', { name: 'Create project', exact: true }).click()
    const form = page.getByRole('dialog', { name: 'Create project' })
    const name = form.getByLabel('Project name')
    const submit = form.getByRole('button', { name: 'Create project', exact: true })
    await name.fill('Existing')
    await expect(form.getByText(/already uses this name/)).toBeVisible()
    await expect(submit).toBeDisabled()
    await name.fill('Recoverable')
    await writeFile(gitConfig, '[user]\n useConfigOnly = true\n')
    await submit.click()
    await expect(form.getByRole('alert')).toContainText('Set your Git name and email')
    await expect(name).toHaveValue('Recoverable')
    expect(await readdir(destination)).toEqual(['Existing'])

    const hooks = join(directory, 'hooks')
    await mkdir(hooks)
    await writeFile(
      join(hooks, 'pre-commit'),
      '#!/bin/sh\necho "Test hook rejected commit" >&2\nexit 1\n',
      { mode: 0o700 },
    )
    await writeFile(gitConfig, `${identity}[core]\n hooksPath = ${hooks}\n`)
    await submit.click()
    await expect(form.getByRole('alert')).toContainText('Test hook rejected commit')
    await expect(form.getByRole('button', { name: 'Reveal folder' })).toBeVisible()
    expect(await readFile(join(destination, 'Recoverable', 'README.md'), 'utf8')).toBe(
      '# Recoverable\n',
    )
    await page.reload()
    await page.getByRole('button', { name: 'Create project', exact: true }).click()
    await name.fill('Recoverable')
    await writeFile(gitConfig, identity)
    await form.getByRole('button', { name: 'Retry initial commit' }).click()
    const { page: project } = await waitForProjectPage({
      pages: () => launched.app.windows(),
    })
    await expect(project.getByText('No app to preview yet')).toBeVisible()
  } finally {
    await fixture.close()
  }
})

test('a failed workspace launch leaves an Open project action above search results', async () => {
  const fixture = await launchCreationApp()
  try {
    const { launched } = fixture
    const page = launched.window
    await launched.app.evaluate(({ BrowserWindow }) => {
      const loadURL = BrowserWindow.prototype.loadURL
      let failOpening = true
      BrowserWindow.prototype.loadURL = function (url, options) {
        if (failOpening && url.endsWith('/#/')) {
          failOpening = false
          return Promise.reject(new Error('Test workspace launch failed'))
        }
        return loadURL.call(this, url, options)
      }
    })
    await page
      .getByRole('searchbox', { name: 'Search projects' })
      .fill('different project')
    await page.getByRole('button', { name: 'Create project', exact: true }).click()
    const form = page.getByRole('dialog', { name: 'Create project' })
    await form.getByLabel('Project name').fill('Saved Project')
    await form.getByRole('button', { name: 'Create project', exact: true }).click()
    await expect(page.getByText('Created Saved Project')).toBeVisible()
    await expect(page.getByText('No matching projects', { exact: true })).toBeVisible()
    await expect(page.getByText(/Test workspace launch failed/)).toBeVisible()
    await page.getByRole('button', { name: 'Open project', exact: true }).click()
    const { page: project } = await waitForProjectPage({
      pages: () => launched.app.windows(),
    })
    await expect(project.getByText('No app to preview yet')).toBeVisible()
  } finally {
    await fixture.close()
  }
})
