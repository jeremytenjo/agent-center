import { expect, test, type Page } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

// Each default the settings pages show, by its combobox label prefix. Project,
// Create feature and Commit message are on Project settings; each built-in
// agent type's default is on its card on the Agent types page.
const rows = {
  project: 'Project',
  task: 'Task',
  featureAgent: 'Feature Agent',
  createFeature: 'Create feature',
  commitMessage: 'Commit message',
} as const

const modelIds: Record<string, string> = {
  'Claude Opus 5.5': 'claude-opus-5-5',
  'Claude Sonnet 5.5': 'claude-sonnet-5-5',
  'Claude Haiku 5.5': 'claude-haiku-5-5',
}

const comboboxes = (props: { window: Page; row: string }) => {
  // Create feature and Commit message rows name their model combobox without "default".
  const suffix =
    props.row === rows.createFeature || props.row === rows.commitMessage ? '' : ' default'
  return {
    model: props.window.getByRole('combobox', {
      name: `${props.row}${suffix} model`,
      exact: true,
    }),
    effort: props.window.getByRole('combobox', {
      name: `${props.row}${suffix} effort`,
      exact: true,
    }),
  }
}

/** The model id and effort one settings row shows. */
const shown = async (props: { window: Page; row: string }) => {
  const { model, effort } = comboboxes(props)
  await expect(model).toBeEnabled()
  await expect(effort).toBeEnabled()
  const modelText = (await model.textContent()) ?? ''
  const modelId = Object.entries(modelIds).find(([name]) =>
    modelText.startsWith(name),
  )?.[1]
  return { modelId, effort: ((await effort.textContent()) ?? '').trim().toLowerCase() }
}

const choose = async (props: {
  window: Page
  row: string
  field: 'model' | 'effort'
  option: RegExp
}) => {
  const box = comboboxes(props)[props.field]
  await box.click()
  await props.window.getByRole('option', { name: props.option }).click()
  await expect(box).toHaveText(props.option)
  await expect(box).toBeEnabled()
}

test.describe('model and effort defaults from settings', () => {
  let launched: LaunchedApp

  const openSettings = async () => {
    await launched.window.evaluate(() => {
      window.location.hash = '#/agent-center/settings/general'
    })
    await expect(
      launched.window.getByRole('combobox', {
        name: 'Project default model',
        exact: true,
      }),
    ).toBeVisible()
  }

  const openAgentTypes = async () => {
    await launched.window.evaluate(() => {
      window.location.hash = '#/agent-center/agent-types'
    })
    await expect(
      launched.window.getByRole('combobox', { name: 'Task default model', exact: true }),
    ).toBeVisible()
  }

  /** Opens the page that shows this row's default. */
  const openFor = (row: string) =>
    row === rows.task || row === rows.featureAgent ? openAgentTypes() : openSettings()

  const shownOn = async (row: string) => {
    await openFor(row)
    return shown({ window: launched.window, row })
  }

  const chooseOn = async (props: Omit<Parameters<typeof choose>[0], 'window'>) => {
    await openFor(props.row)
    await choose({ window: launched.window, ...props })
  }

  /** The `--model` and `--effort` Claude ran the turn whose message was `message` with. */
  const ranWith = async (message: string) => {
    let turn: { args: string[] } | undefined
    await expect
      .poll(async () => {
        turn = (await launched.conversationTurns()).find((candidate) =>
          candidate.input.includes(message),
        )
        return Boolean(turn)
      })
      .toBe(true)
    const args = turn!.args
    return {
      modelId: args[args.indexOf('--model') + 1],
      effort: args[args.indexOf('--effort') + 1],
    }
  }

  /** Starts each kind of agent with the current settings and returns what each ran with. */
  const startEach = async (label: string) => {
    const { conversation } = await launched.api<{
      conversation: { id: string; modelId: string; effort: string }
    }>({ path: '/api/agent-conversations', body: { typeId: 'task' } })
    await launched.api({
      path: `/api/agent-conversations/${conversation.id}/messages`,
      body: { message: `task ${label}` },
    })

    const featureId = launched.project.featureId
    const agents = await launched.api<{ activeAgentId: string }>({
      path: `/api/features/${featureId}/chat-agents`,
      body: { name: `Agent ${label}` },
    })
    await launched.api({
      path: `/api/features/${featureId}/chat-agents/${agents.activeAgentId}/messages`,
      body: { message: `feature agent ${label}` },
    })

    await launched.api({
      path: '/api/features',
      body: { brief: `Plan feature ${label}` },
    })

    await launched.api({ path: '/api/source-control/generate-message', body: {} })
    const turns = await launched.claudeTurns()
    const commit = [...turns].reverse().find((turn) => turn.args.includes('json'))!.args

    return {
      conversation,
      ran: {
        task: await ranWith(`task ${label}`),
        featureAgent: await ranWith(`feature agent ${label}`),
        createFeature: await ranWith(`Plan feature ${label}`),
        commitMessage: {
          modelId: commit[commit.indexOf('--model') + 1],
          effort: commit[commit.indexOf('--effort') + 1],
        },
      },
    }
  }

  const shownEach = async () => ({
    task: await shownOn(rows.task),
    featureAgent: await shownOn(rows.featureAgent),
    createFeature: await shownOn(rows.createFeature),
    commitMessage: await shownOn(rows.commitMessage),
  })

  let first: Awaited<ReturnType<typeof startEach>>['conversation']

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
    await launched.api({
      path: '/api/agent-models/connect-claude',
      body: { account: 'project' },
    })
    await launched.window.reload()
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('new agents start with the defaults the settings page shows', async () => {
    const project = await shownOn(rows.project)
    const before = await shownEach()
    // Built-in agent types follow the project default until one is set for them.
    expect(before.task).toEqual(project)
    expect(before.featureAgent).toEqual(project)

    const started = await startEach('with defaults')
    first = started.conversation
    expect(started.ran).toEqual(before)
  })

  test('changed defaults apply to new agents, and existing agents keep theirs', async () => {
    await chooseOn({ row: rows.project, field: 'effort', option: /^Low$/ })
    await chooseOn({
      row: rows.task,
      field: 'model',
      option: /^Claude Sonnet 5\.5/,
    })
    await chooseOn({ row: rows.task, field: 'effort', option: /^Max$/ })
    await chooseOn({
      row: rows.createFeature,
      field: 'model',
      option: /^Claude Haiku 5\.5/,
    })
    await chooseOn({
      row: rows.commitMessage,
      field: 'model',
      option: /^Claude Sonnet 5\.5/,
    })
    await chooseOn({ row: rows.commitMessage, field: 'effort', option: /^Medium$/ })

    const after = await shownEach()
    expect(after.task).toEqual({ modelId: 'claude-sonnet-5-5', effort: 'max' })
    // The feature agent has no default of its own, so it follows the project default.
    expect(after.featureAgent).toEqual({ modelId: 'claude-opus-5-5', effort: 'low' })
    expect(after.createFeature.modelId).toBe('claude-haiku-5-5')
    expect(after.commitMessage).toEqual({
      modelId: 'claude-sonnet-5-5',
      effort: 'medium',
    })

    const started = await startEach('after changes')
    expect(started.ran).toEqual(after)

    // A conversation keeps the model and effort it started with.
    const { conversation } = await launched.api<{
      conversation: { modelId: string; effort: string }
    }>({ path: `/api/agent-conversations/${first.id}` })
    expect({ modelId: conversation.modelId, effort: conversation.effort }).toEqual({
      modelId: first.modelId,
      effort: first.effort,
    })
    await launched.api({
      path: `/api/agent-conversations/${first.id}/messages`,
      body: { message: 'first conversation again' },
    })
    expect(await ranWith('first conversation again')).toEqual({
      modelId: first.modelId,
      effort: first.effort,
    })
  })

  test('the settings survive a reload', async () => {
    await launched.window.reload()
    expect(await shownOn(rows.project)).toEqual({
      modelId: 'claude-opus-5-5',
      effort: 'low',
    })
    expect(await shownOn(rows.task)).toEqual({
      modelId: 'claude-sonnet-5-5',
      effort: 'max',
    })
  })
})
