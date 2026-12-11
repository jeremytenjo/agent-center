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
 * Phase 4 desktop end-to-end observability workflow on the deterministic fake
 * Claude Code CLI:
 * 1. Manager creates and proposes an initiative; user authorizes via native dialog.
 * 2. Manager dispatches Revision 1; Agent Center creates an implementation conversation.
 * 3. Implementation reports; report returns to Manager automatically.
 * 4. Handoffs panel inspects Exchange, Live Output, and Artifacts for Revision 1.
 * 5. Manager requests changes and dispatches Revision 2 (reusing the same conversation).
 * 6. Revision 2 completes and Manager accepts.
 * 7. Revision/Attempt selectors switch between Revision 2 (current) and Revision 1
 *    (historical), verifying historical preservation and execution isolation.
 */

const shots = process.env.E2E_SCREENSHOT_DIR

async function shot(window: Page, name: string): Promise<void> {
  if (shots) await window.screenshot({ path: join(shots, `${name}.png`) })
}

test.describe('Phase 4 execution observability workflow', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (await launchApp({ env: { AGENT_CENTER_SOURCE: '1' } })).launched
    await connectClaude({ launched })
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('inspects revisions, attempts, Exchange, Live Output, and Artifacts across a revision cycle', async () => {
    test.setTimeout(300_000)
    const { window } = launched

    const { conversation: manager } = await launched.api<{ conversation: Conversation }>({
      path: '/api/agent-conversations',
      body: { typeId: 'manager', title: 'Observability Manager', ...E2E_AGENT_MODEL },
    })

    // Open Handoffs panel
    await window.getByRole('tab', { name: /^Handoffs/ }).click()
    const panel = window.getByTestId('handoffs-panel')
    await expect(panel).toBeVisible()

    // 1. Manager creates initiative and requests authorization
    const [createdInit] = await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'initiative_create',
          args: {
            title: 'Metrics Observability',
            objective: 'Add metrics endpoint and verify it.',
            scope: {
              scope: 'Metrics endpoint and tests.',
              requirements: ['Implement metrics handler', 'Add verification test'],
              acceptanceCriteria: ['Metrics endpoint responds with 200'],
            },
          },
        },
      ],
    })
    const initiativeId = (createdInit as { initiative: Initiative }).initiative.id

    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'initiative_request_authorization',
          args: { id: initiativeId, expectedScopeVersion: 1 },
        },
      ],
    })

    // 2. Human authorizes initiative via native dialog
    const controls = panel
      .getByTestId('initiative-controls')
      .filter({ hasText: 'Metrics Observability' })
    await expect(controls).toBeVisible({ timeout: 15_000 })
    await answerDialog({ launched, button: 1 })
    await controls.getByRole('button', { name: 'Authorize' }).click()
    await expect
      .poll(
        async () =>
          (
            await launched.api<{ initiative: Initiative }>({
              path: `/api/initiatives/${initiativeId}`,
            })
          ).initiative.status,
        { timeout: 15_000 },
      )
      .toBe('authorized')

    // 3. Manager creates and dispatches Revision 1
    const [createdHandoff] = await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_create',
          args: {
            initiativeId,
            title: 'Add metrics handler',
            revision: {
              objective: 'Implement initial metrics handler.',
              instructions: 'Create the initial metrics handler and submit a report.',
            },
          },
        },
      ],
    })
    const handoffId = (createdHandoff as { handoff: { id: string } }).handoff.id
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [{ tool: 'handoff_dispatch', args: { id: handoffId } }],
    })

    // 4. Wait for Revision 1 to complete and return to Manager
    const readHandoff = () =>
      launched.api<{
        handoff: { status: string; destinationConversationId: string | null }
        runs: { id: string; status: string; destinationConversationId: string | null }[]
      }>({ path: `/api/handoffs/${handoffId}` })
    await expect
      .poll(async () => (await readHandoff()).handoff.status, { timeout: 90_000 })
      .toBe('awaiting_review')

    const afterRev1 = await readHandoff()
    const implConversationId = afterRev1.handoff.destinationConversationId
    expect(implConversationId).toBeTruthy()
    const run1Id = afterRev1.runs[0]!.id

    // Open handoff detail in panel
    const row = panel.getByTestId('handoff-row').filter({ hasText: 'Add metrics handler' })
    await expect(row).toBeVisible({ timeout: 15_000 })
    await row.click()
    const detail = window.getByTestId('handoff-detail')
    await expect(detail.getByTestId('handoff-execution-selectors')).toBeVisible()
    await expect(detail.getByText('Instructions from the Manager')).toBeVisible()
    await shot(window, 'phase4-1-exchange-rev1')

    // Inspect Live Output for Attempt 1
    await detail.getByRole('tab', { name: 'Live Output' }).click()
    await expect(detail.getByTestId('handoff-live-output')).toBeVisible()
    await expect(
      detail.getByRole('button', { name: 'Open implementation conversation' }),
    ).toBeVisible()
    await shot(window, 'phase4-2-live-output-attempt1')

    // Inspect Artifacts for Attempt 1
    await detail.getByRole('tab', { name: 'Artifacts' }).click()
    await expect(detail.getByTestId('handoff-artifacts')).toBeVisible()
    await expect(detail.getByTestId('handoff-git-diff-attribution')).toBeVisible()
    await shot(window, 'phase4-3-artifacts-attempt1')

    // Wait for the Manager's automatic report-delivery turn to settle before sending review
    const waitIdle = async (conversationId: string) => {
      await expect
        .poll(
          async () =>
            (
              await launched.api<{ busy: boolean }>({
                path: `/api/agent-conversations/${conversationId}`,
              })
            ).busy,
          { timeout: 30_000 },
        )
        .toBe(false)
    }
    await waitIdle(manager.id)

    // 5. Manager requests changes, writes Revision 2, and dispatches (reusing impl conversation)
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_review',
          args: {
            id: handoffId,
            decision: 'changes_requested',
            feedback: 'Add uptime gauge to the metrics payload.',
          },
        },
        {
          tool: 'handoff_revise',
          args: {
            id: handoffId,
            expectedRevision: 1,
            revision: {
              objective: 'Add uptime gauge to metrics handler.',
              instructions: 'Include uptimeSeconds in the metrics payload and report.',
              reason: 'Manager requested uptime gauge.',
            },
          },
        },
        { tool: 'handoff_dispatch', args: { id: handoffId } },
      ],
    })

    await expect
      .poll(
        async () => {
          const current = await readHandoff()
          return current.runs.length >= 2 ? current.handoff.status : 'waiting'
        },
        { timeout: 90_000 },
      )
      .toBe('awaiting_review')

    const afterRev2 = await readHandoff()
    expect(afterRev2.runs.length).toBe(2)
    // Reused the same implementation conversation
    expect(afterRev2.runs[1]!.destinationConversationId).toBe(implConversationId)

    await waitIdle(manager.id)

    // 6. Manager accepts Revision 2
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_review',
          args: {
            id: handoffId,
            decision: 'accepted',
            feedback: 'Metrics handler and uptime gauge look good.',
          },
        },
      ],
    })
    await expect
      .poll(async () => (await readHandoff()).handoff.status, { timeout: 15_000 })
      .toBe('accepted')

    // 7. Verify Exchange shows both revisions, review feedback, and acceptance
    await detail.getByRole('tab', { name: 'Exchange' }).click()
    await expect(detail.getByText('Manager accepted the implementation')).toBeVisible({
      timeout: 15_000,
    })
    await expect(detail.getByText('Manager requested changes')).toBeVisible()
    await shot(window, 'phase4-4-exchange-accepted-two-revisions')

    // 8. Switch selector to historical Revision 1 and verify historical banner + Return to current
    await detail.getByTestId('handoff-revision-select').click()
    await window.getByRole('option', { name: /Rev 1/ }).click()
    await expect(detail.getByText('Inspecting historical execution')).toBeVisible()
    await shot(window, 'phase4-5-historical-revision-selected')

    // Verify historical execution API isolates Attempt 1 from Attempt 2
    const exec1 = await launched.api<{ runId: string; revision: number; turns: { text: string }[] }>({
      path: `/api/handoffs/${handoffId}/runs/${run1Id}/execution`,
    })
    expect(exec1.runId).toBe(run1Id)
    expect(exec1.revision).toBe(1)

    // Return to current revision
    await detail.getByRole('button', { name: 'Return to current' }).click()
    await expect(detail.getByText('Inspecting historical execution')).toHaveCount(0)

    // Capture Light Theme screenshot
    await window.evaluate(() => document.documentElement.classList.remove('dark'))
    await shot(window, 'phase4-6-light-theme')
    await window.evaluate(() => document.documentElement.classList.add('dark'))

    // Verify implementation conversation actually ran both turns
    const implThread = await conversationOf(launched, implConversationId!)
    const instructionTurns = implThread.messages.filter(
      (m) => m.handoff?.kind === 'instructions',
    )
    expect(instructionTurns.length).toBe(2)
  })
})
