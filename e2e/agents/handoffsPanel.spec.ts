import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { connectClaude, E2E_AGENT_MODEL } from '../fixtures/connectClaude/connectClaude'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'
import {
  answerDialog,
  conversationOf,
  managerTurn,
  type Conversation,
  type HandoffDetails,
  type Initiative,
} from '../fixtures/managerTurns/managerTurns'

/**
 * Phase 3 in the desktop app, on the deterministic fake Claude Code CLI: two
 * built-in Managers in one project each run an initiative. The Handoffs panel
 * follows both live (the handoff tools run in the runtime supervisor), counts
 * what needs the person on its tab, authorizes through the inline initiative
 * controls and main's native confirmation, opens a handoff's exchange, live
 * output and artifacts, and narrows to the current agent. Reports return only
 * to the Manager that started the work.
 */

const shots = process.env.E2E_SCREENSHOT_DIR

async function shot(window: Page, name: string): Promise<void> {
  if (shots) await window.screenshot({ path: join(shots, `${name}.png`) })
}

test.describe('the Handoffs panel with two Managers', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    // The panel is new renderer code, so serve the renderer from source.
    launched = (await launchApp({ env: { AGENT_CENTER_SOURCE: '1' } })).launched
    await connectClaude({ launched })
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('follows two Managers live, authorizes inline, and shows a handoff end to end', async () => {
    test.setTimeout(300_000)
    const { window } = launched

    const createManager = async (title: string) =>
      (
        await launched.api<{ conversation: Conversation }>({
          path: '/api/agent-conversations',
          body: { typeId: 'manager', title, ...E2E_AGENT_MODEL },
        })
      ).conversation
    const docs = await createManager('Docs Manager')
    const release = await createManager('Release Manager')

    // The panel is open before any initiative exists; everything after arrives live.
    const tab = window.getByRole('tab', { name: /^Handoffs/ })
    await tab.click()
    const panel = window.getByTestId('handoffs-panel')
    await expect(panel).toBeVisible()
    await expect(panel.getByText('No handoffs yet')).toBeVisible()

    const propose = async (props: { managerId: string; title: string }) => {
      const [created] = await managerTurn({
        launched,
        conversationId: props.managerId,
        calls: [
          {
            tool: 'initiative_create',
            args: {
              title: props.title,
              objective: `${props.title}.`,
              scope: { scope: `${props.title}.`, requirements: ['Write the file'] },
            },
          },
        ],
      })
      const initiativeId = (created as { initiative: Initiative }).initiative.id
      await managerTurn({
        launched,
        conversationId: props.managerId,
        calls: [
          {
            tool: 'initiative_request_authorization',
            args: { id: initiativeId, expectedScopeVersion: 1 },
          },
        ],
      })
      return { initiativeId }
    }
    const { initiativeId: docsInitiative } = await propose({
      managerId: docs.id,
      title: 'Write the guide',
    })
    const { initiativeId: releaseInitiative } = await propose({
      managerId: release.id,
      title: 'Prepare the release',
    })

    // Both requests reach the open panel and the tab's counter without a reload.
    const counter = window.getByTestId('handoffs-attention-count')
    await expect(counter).toHaveText('2', { timeout: 15_000 })
    await expect(panel.getByText('Needs attention: 2')).toBeVisible()
    const groups = panel.getByTestId('handoff-manager-group')
    await expect(groups).toHaveCount(2)
    await expect(groups.filter({ hasText: 'Docs Manager' })).toContainText(
      'Write the guide',
    )
    await expect(groups.filter({ hasText: 'Release Manager' })).toContainText(
      'Prepare the release',
    )
    await shot(window, 'phase3-1-panel-two-managers-awaiting-authorization')

    // Authorize both from the panel's inline controls, through the native confirmation.
    const status = async (initiativeId: string) =>
      (
        await launched.api<{ initiative: Initiative }>({
          path: `/api/initiatives/${initiativeId}`,
        })
      ).initiative.status
    for (const [initiativeId, title] of [
      [docsInitiative, 'Write the guide'],
      [releaseInitiative, 'Prepare the release'],
    ] as const) {
      const controls = panel.getByTestId('initiative-controls').filter({ hasText: title })
      await answerDialog({ launched, button: 1 })
      await controls.getByRole('button', { name: 'Authorize' }).click()
      await expect
        .poll(() => status(initiativeId), { timeout: 15_000 })
        .toBe('authorized')
    }
    await expect(counter).toHaveCount(0, { timeout: 15_000 })

    // Each Manager dispatches one handoff. The fake implementation agent reports.
    const dispatch = async (props: {
      managerId: string
      initiativeId: string
      title: string
    }) => {
      const [created] = await managerTurn({
        launched,
        conversationId: props.managerId,
        calls: [
          {
            tool: 'handoff_create',
            args: {
              initiativeId: props.initiativeId,
              title: props.title,
              revision: {
                objective: `${props.title}.`,
                instructions: `${props.title} in one file.`,
              },
            },
          },
        ],
      })
      const handoffId = (created as { handoff: { id: string } }).handoff.id
      await managerTurn({
        launched,
        conversationId: props.managerId,
        calls: [{ tool: 'handoff_dispatch', args: { id: handoffId } }],
      })
      return { handoffId }
    }
    const { handoffId: guide } = await dispatch({
      managerId: docs.id,
      initiativeId: docsInitiative,
      title: 'Draft GUIDE.md',
    })
    const { handoffId: notes } = await dispatch({
      managerId: release.id,
      initiativeId: releaseInitiative,
      title: 'Draft RELEASE.md',
    })
    const handoffStatus = async (handoffId: string) =>
      (await launched.api<HandoffDetails>({ path: `/api/handoffs/${handoffId}` })).handoff
        .status
    for (const handoffId of [guide, notes])
      await expect
        .poll(() => handoffStatus(handoffId), { timeout: 90_000 })
        .toBe('awaiting_review')

    // The panel followed both handoffs to review.
    const rows = panel.getByTestId('handoff-row')
    await expect(rows).toHaveCount(2)
    await expect(rows.filter({ hasText: 'Draft GUIDE.md' })).toContainText(
      'Awaiting review',
      {
        timeout: 15_000,
      },
    )
    await expect(rows.filter({ hasText: 'Draft RELEASE.md' })).toContainText(
      'Awaiting review',
    )
    await shot(window, 'phase3-2-panel-both-awaiting-review')

    // Each report returned to its own Manager, and only there.
    const reportsIn = async (managerId: string) =>
      (await conversationOf(launched, managerId)).messages
        .filter((message) => message.handoff?.kind === 'report')
        .map((message) => (message.handoff as { handoffId?: string }).handoffId)
    expect(await reportsIn(docs.id)).toEqual([guide])
    expect(await reportsIn(release.id)).toEqual([notes])

    // The detail: the exchange, the live output, and the artifacts.
    await rows.filter({ hasText: 'Draft GUIDE.md' }).click()
    const detail = window.getByTestId('handoff-detail')
    await expect(detail.getByRole('heading', { name: 'Draft GUIDE.md' })).toBeVisible()
    await expect(detail.getByText('Instructions from the Manager')).toBeVisible()
    await expect(detail.getByText(/not verified by Agent Center/).first()).toBeVisible()
    await shot(window, 'phase3-3-handoff-exchange')
    await detail.getByRole('tab', { name: 'Live Output' }).click()
    await expect(
      detail.getByRole('button', { name: 'Open implementation conversation' }),
    ).toBeVisible()
    await shot(window, 'phase3-4-handoff-live-output')
    await detail.getByRole('tab', { name: 'Artifacts' }).click()
    await expect(detail.getByText('Recorded by Agent Center').first()).toBeVisible()
    await shot(window, 'phase3-5-handoff-artifacts')

    // Opening the Manager narrows the panel to its own work.
    await window.goto(`${launched.serverUrl}/#/?conversation=${docs.id}`)
    await expect(
      window.getByRole('textbox', { name: 'Message this agent' }),
    ).toBeVisible()
    await window.getByRole('tab', { name: /^Handoffs/ }).click()
    const scoped = window.getByTestId('handoffs-panel')
    const back = scoped.getByRole('button', { name: 'All handoffs' })
    if (await back.isVisible()) await back.click()
    await scoped.getByRole('tab', { name: 'Current Agent' }).click()
    await expect(scoped.getByTestId('handoff-row')).toHaveCount(1)
    await expect(scoped.getByText('Draft GUIDE.md')).toBeVisible()
    await expect(scoped.getByText('Draft RELEASE.md')).toHaveCount(0)
    await shot(window, 'phase3-6-panel-current-agent')

    // The Manager's thread shows the report as a compact card linked to the panel.
    const card = window.getByTestId('handoff-report-card').first()
    await card.scrollIntoViewIfNeeded()
    await expect(card).toContainText('Draft GUIDE.md')
    await expect(card).toContainText('Awaiting review')
    await shot(window, 'phase3-7-inline-report-card')
    await card.getByRole('button', { name: 'View exchange' }).click()
    await expect(
      window
        .getByTestId('handoff-detail')
        .getByRole('heading', { name: 'Draft GUIDE.md' }),
    ).toBeVisible()
  })
})
