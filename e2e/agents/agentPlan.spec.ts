import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { connectClaude, E2E_AGENT_MODEL } from '../fixtures/connectClaude/connectClaude'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

const repositoryRoot = join(import.meta.dirname, '..', '..')
const shots = process.env.E2E_SCREENSHOT_DIR

async function shot(window: Page, name: string): Promise<void> {
  if (shots) await window.screenshot({ path: join(shots, `${name}.png`) })
}

test.describe('the pinned plan in a conversation', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
    await connectClaude({ launched })
    await launched.window.reload()
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('follows the agent checklist live and collapses when the turn ends', async () => {
    const window = launched.window
    const rail = window.getByRole('complementary', { name: 'Agent conversations' })
    const back = rail.getByRole('button', { name: 'Back to agent conversations' })
    const newAgent = rail.getByRole('button', { name: 'New Agent' }).first()
    await expect(back.or(newAgent).first()).toBeVisible()
    if (await back.isVisible()) await back.click()
    await newAgent.click()
    await expect(rail.getByRole('button', { name: 'Agent type: Task' })).toBeVisible()
    // The first message goes through the new-agent composer, then the
    // conversation's own composer takes its place.
    const composer = rail.getByRole('textbox', { name: /^Message (a new|this) agent/ })

    await composer.fill('plan:4000')
    await composer.press('Enter')

    const card = rail.locator('[data-slot="collapsible"]').filter({ hasText: /^Plan/ })
    const status = rail.getByRole('status')
    // The first step is active: open card, its active label in the working line.
    await expect(card).toContainText('0/3 done')
    await expect(card.getByText('Inspect the code')).toBeVisible()
    await expect(card.getByText('Run the tests')).toBeVisible()
    await expect(status).toContainText('Inspecting the code')
    await shot(window, 'plan-step-1')

    // Updates replace the card in place instead of stacking a new one.
    await expect(card).toContainText('1/3 done')
    await expect(status).toContainText('Editing the runner')
    await expect(card).toHaveCount(1)
    await shot(window, 'plan-step-2')

    // The working line sits below the pinned plan.
    const cardBox = await card.boundingBox()
    const statusBox = await status.boundingBox()
    expect(cardBox && statusBox).toBeTruthy()
    expect(statusBox!.y).toBeGreaterThan(cardBox!.y)

    // TodoWrite never shows up as a tool step.
    await expect(rail.getByText(/TodoWrite/)).toHaveCount(0)

    // The turn ends: the reply lands and the plan collapses to its count.
    await expect(rail.getByText('Plan finished.')).toBeVisible({ timeout: 30_000 })
    await expect(card).toContainText('3/3 done')
    await expect(card.getByText('Inspect the code')).toBeHidden()
    await shot(window, 'plan-done-collapsed')
    await card.getByRole('button', { name: /Plan/ }).click()
    await expect(card.getByText('Inspect the code')).toBeVisible()
    await shot(window, 'plan-done-expanded')

    // Test turns run on Haiku at medium effort, not the largest default model.
    const turn = (await launched.conversationTurns()).find((candidate) =>
      candidate.input.includes('plan:4000'),
    )
    expect(turn?.args[turn.args.indexOf('--model') + 1]).toBe(E2E_AGENT_MODEL.modelId)
    expect(turn?.args[turn.args.indexOf('--effort') + 1]).toBe(E2E_AGENT_MODEL.effort)
  })

  test('a feature chat pins the feature tasks instead of the agent checklist', async () => {
    const window = launched.window
    const featureId = launched.project.featureId
    execFileSync(
      process.execPath,
      [
        '--import',
        'tsx',
        join(repositoryRoot, 'src', 'cli', 'ac.ts'),
        'task',
        'claim',
        'T-01',
        '--feature',
        featureId,
        '--agent',
        'e2e',
      ],
      { cwd: repositoryRoot, env: { ...process.env, AC_ROOT: launched.project.root } },
    )
    const created = await launched.api<{ activeAgentId: string }>({
      path: `/api/features/${featureId}/chat-agents`,
      body: { name: 'Planner' },
    })
    await window.goto(
      `${launched.serverUrl}/#/?agentFeature=${featureId}&agent=${created.activeAgentId}`,
    )
    const card = window
      .locator('[data-slot="collapsible"]')
      .filter({ hasText: /^Feature tasks/ })
    await expect(card).toContainText('0/1 done')

    await launched.api({
      path: `/api/features/${featureId}/chat-agents/${created.activeAgentId}/messages`,
      body: { message: 'plan:2500' },
    })
    // While the agent works, the task card is open with its real status.
    await expect(card.getByText('T-01 · Implement workflow')).toBeVisible({
      timeout: 30_000,
    })
    await expect(card).toContainText('In progress')
    await shot(window, 'feature-tasks-working')
    // The agent's own checklist never appears in a feature chat.
    await expect(window.getByText('Inspect the code')).toHaveCount(0)
    await expect(window.getByText('Plan finished.')).toBeVisible({ timeout: 30_000 })
    await expect(window.getByText('Edit the runner')).toHaveCount(0)
    await shot(window, 'feature-tasks-idle')
  })
})
