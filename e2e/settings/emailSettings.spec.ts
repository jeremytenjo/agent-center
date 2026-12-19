import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

type EmailSettingsView = {
  agentSearch: { modelId: string; effort: string; usesDefault: boolean }
}

/**
 * Settings > Email: the model and effort the email agent searches with. It
 * starts on the main default model, saves a choice, keeps it across a
 * reload, and goes back to the default.
 */
test.describe('email settings', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
    // Email uses the Agent Center accounts, so connect the fake Claude there,
    // as the AI Providers settings page does.
    const status = await launched.window.evaluate(async () => {
      const response = await fetch('/api/agent-models/connect-claude', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Ac-Provider-Scope': 'global' },
        body: JSON.stringify({ account: 'project' }),
      })
      return `${response.status} ${await response.text()}`.slice(0, 300)
    })
    expect(status).toMatch(/^200 /)
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  const open = async () => {
    await launched.window.evaluate(() => {
      window.location.hash = '#/settings/email'
    })
    await expect(
      launched.window
        .getByRole('tablist', { name: 'Agent Center settings sections' })
        .getByRole('tab', { name: 'Email' }),
    ).toHaveAttribute('data-state', 'active')
  }

  const model = () =>
    launched.window.getByRole('combobox', { name: 'Email agent model', exact: true })
  const effort = () =>
    launched.window.getByRole('combobox', { name: 'Email agent effort', exact: true })
  const stored = () =>
    launched.api<EmailSettingsView>({ path: '/api/email/settings', method: 'GET' })

  test('chooses the email agent model and effort, keeps them, and resets', async () => {
    await open()
    await expect(model()).toBeEnabled()
    const defaults = await launched.window.evaluate(async () => {
      const response = await fetch('/api/agent-models', {
        headers: { 'X-Ac-Provider-Scope': 'global' },
      })
      return (await response.json()) as { defaultModelId: string; defaultEffort: string }
    })
    await expect(launched.window.getByText('Default', { exact: true })).toBeVisible()
    expect((await stored()).agentSearch).toMatchObject({
      modelId: defaults.defaultModelId,
      effort: defaults.defaultEffort,
      usesDefault: true,
    })
    expect(defaults.defaultModelId).not.toBe('claude-haiku-5-5')

    await model().click()
    await launched.window.getByRole('option', { name: /Claude Haiku 5\.5/ }).click()
    await expect(model()).toHaveText(/Claude Haiku 5\.5/)
    await expect(effort()).toBeEnabled()
    await effort().click()
    await launched.window.getByRole('option', { name: 'High', exact: true }).click()
    await expect(effort()).toHaveText('High')
    await expect
      .poll(async () => (await stored()).agentSearch)
      .toMatchObject({ modelId: 'claude-haiku-5-5', effort: 'high', usesDefault: false })

    await launched.window.reload()
    await open()
    await expect(model()).toHaveText(/Claude Haiku 5\.5/)
    await expect(effort()).toHaveText('High')

    await launched.window.getByRole('button', { name: 'Reset to default' }).click()
    await expect(
      launched.window.getByRole('button', { name: 'Reset to default' }),
    ).toHaveCount(0)
    expect((await stored()).agentSearch.usesDefault).toBe(true)
    await expect(model()).not.toHaveText(/Claude Haiku 5\.5/)
  })
})
