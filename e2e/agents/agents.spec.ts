import { expect, test } from '@playwright/test'

import { connectClaude } from '../fixtures/connectClaude/connectClaude'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

test.describe('starting and running an agent from the app', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
    // Connecting a provider is its own flow; these tests start once Claude is connected.
    await connectClaude({ launched })
    await launched.api({
      method: 'POST',
      path: '/api/agent-models/type-default',
      body: { typeId: 'task', modelId: 'claude-haiku-5-5', effort: 'low' },
    })
    await launched.api({
      method: 'POST',
      path: '/api/agent-models/type-default',
      body: { typeId: 'manager', modelId: 'claude-opus-5-5', effort: 'high' },
    })
    await launched.window.reload()
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('a new Task agent answers a message sent from the composer', async () => {
    const window = launched.window
    const rail = window.getByRole('complementary', { name: 'Agent conversations' })
    await rail.getByRole('button', { name: 'New Agent' }).first().click()
    await expect(rail.getByRole('button', { name: 'Agent type: Task' })).toBeVisible()
    const model = rail.getByRole('button', { name: /Model: / })
    await expect(model).toHaveAccessibleName(/Haiku.*Low/)
    await model.click()
    await window.getByRole('option', { name: /Sonnet/ }).click()
    await expect(model).toHaveAccessibleName(/Sonnet.*Low/)
    await rail.getByRole('button', { name: 'Agent type: Task' }).click()
    await window.getByRole('menuitem', { name: /^Manager/ }).click()
    await expect(model).toHaveAccessibleName(/Opus.*High/)
    await rail.getByRole('button', { name: 'Agent type: Manager' }).click()
    await window.getByRole('menuitem', { name: /^Task/ }).click()
    await expect(model).toHaveAccessibleName(/Haiku.*Low/)
    await model.click()
    await window.getByRole('option', { name: /Sonnet/ }).click()
    // The first message goes through the new-agent composer, then the
    // conversation's own composer takes its place.
    const composer = rail.getByRole('textbox', { name: /^Message (a new|this) agent/ })
    await composer.fill('Summarize the repository')
    await composer.press('Enter')
    await expect(
      rail.getByText('Fake Claude received: Summarize the repository'),
    ).toBeVisible()
    await expect(composer).toHaveValue('')
    await expect(model).toHaveAccessibleName(/Sonnet.*Low/)
    const types = await launched.api<{
      startDefaults: Record<string, { modelId: string }>
    }>({ path: '/api/agent-types' })
    expect(types.startDefaults.task.modelId).toBe('claude-haiku-5-5')
    // The pane opens mid-turn; the turn is over once Send replaces Stop.
    await expect(rail.getByRole('button', { name: 'Send message' })).toBeVisible()

    const conversations = await launched.api<{ conversations: { typeId: string }[] }>({
      path: '/api/agent-conversations',
    })
    expect(conversations.conversations.some((item) => item.typeId === 'task')).toBe(true)
  })

  test('Stop ends a running turn and the next message resumes the conversation', async () => {
    const window = launched.window
    const rail = window.getByRole('complementary', { name: 'Agent conversations' })
    const composer = rail.getByRole('textbox', { name: 'Message this agent' })
    const turnsBefore = (await launched.conversationTurns()).length

    await composer.fill('wait:60000')
    await composer.press('Enter')
    const stop = rail.getByRole('button', { name: 'Stop agent' })
    await expect(stop).toBeVisible()
    await stop.click()
    await expect(stop).toBeHidden()
    await expect(rail.getByRole('button', { name: 'Send message' })).toBeVisible()

    await composer.fill('Are you still there?')
    await composer.press('Enter')
    await expect(
      rail.getByText('Fake Claude received: Are you still there?'),
    ).toBeVisible()
    const turns = await launched.conversationTurns()
    // The stopped turn never finished; the next one ran in a new process that
    // resumed the same Claude session.
    expect(turns).toHaveLength(turnsBefore + 1)
    const [first, last] = [turns[0]!, turns.at(-1)!]
    expect(last.pid).not.toBe(first.pid)
    // The fake CLI names a new session after its process.
    expect(
      last.args.slice(last.args.indexOf('--resume'), last.args.indexOf('--resume') + 2),
    ).toEqual(['--resume', `e2e-session-${first.pid}`])
  })
})
