import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { connectClaude, E2E_AGENT_MODEL } from '../fixtures/connectClaude/connectClaude'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'
import {
  answerDialog,
  askedDialogs,
  conversationOf,
  managerTurn,
  repliesOf,
  type Conversation,
  type Initiative,
} from '../fixtures/managerTurns/managerTurns'

/**
 * Phase 5 in the desktop app, on the deterministic fake Claude Code CLI (not
 * proof that real providers behave the same): an implementation agent whose
 * instructions hold "ask-manager:<question>" asks its Manager through
 * handoff_request_clarification and ends its turn. Both conversations use the
 * shared project checkout, so every answer here also exercises the
 * shared-checkout exemption (Workflow F).
 *
 * - Workflow A and D: a routine question answered by the Manager resumes the
 *   same run; a structured "changes requested" review carries its required
 *   corrections into the next revision's instructions.
 * - Workflow B: the Manager escalates; the person decides from the card in the
 *   Manager conversation through main's native confirmation; the decision
 *   goes to the Manager, whose answer resumes the same run.
 * - Workflow E: revoking authorization during an open question ends the run,
 *   and a late Manager answer is refused.
 */

const shots = process.env.E2E_SCREENSHOT_DIR

async function shot(window: Page, name: string): Promise<void> {
  if (shots) await window.screenshot({ path: join(shots, `${name}.png`) })
}

type Clarification = {
  id: string
  status: string
  runId: string
  response: { answer: string; respondedBy: { kind: string } } | null
  decision: { choice: string | null; decidedBy: { trusted: boolean } } | null
}
type Details = {
  handoff: { status: string }
  runs: { id: string; status: string; destinationConversationId: string | null }[]
  revisions: unknown[]
}
type View = { clarifications: Clarification[]; reviews: { decision: string }[] }

test.describe('Manager-mediated clarification through the desktop host', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (await launchApp({ env: { AGENT_CENTER_SOURCE: '1' } })).launched
    await connectClaude({ launched })
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('questions reach the Manager, decisions reach the person once, and answers resume the same run', async () => {
    test.setTimeout(420_000)
    const { window } = launched

    const { conversation: manager } = await launched.api<{ conversation: Conversation }>({
      path: '/api/agent-conversations',
      body: { typeId: 'manager', title: 'Coordinate', ...E2E_AGENT_MODEL },
    })
    const openConversation = async (id: string) => {
      await window.goto(`${launched.serverUrl}/#/?conversation=${id}`)
      await expect(
        window.getByRole('textbox', { name: 'Message this agent' }),
      ).toBeVisible()
    }

    // An authorized initiative, through the card and the native confirmation.
    const [created] = await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'initiative_create',
          args: {
            title: 'Index the events',
            objective: 'Make event queries fast.',
            scope: {
              scope: 'Add indexes for the events table.',
              requirements: ['Index'],
            },
          },
        },
      ],
    })
    const initiativeId = (created as { initiative: Initiative }).initiative.id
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
    await openConversation(manager.id)
    const card = window.getByTestId('initiative-authorization-card')
    await expect(card).toBeVisible({ timeout: 10_000 })
    await answerDialog({ launched, button: 1 })
    await card.getByRole('button', { name: 'Authorize' }).click()
    const initiativeStatus = async () =>
      (
        await launched.api<{ initiative: Initiative }>({
          path: `/api/initiatives/${initiativeId}`,
        })
      ).initiative.status
    await expect.poll(initiativeStatus, { timeout: 15_000 }).toBe('authorized')

    const details = (handoffId: string) =>
      launched.api<Details>({ path: `/api/handoffs/${handoffId}` })
    const view = (handoffId: string) =>
      launched.api<View>({ path: `/api/handoffs/${handoffId}?evidence=1` })
    const dispatch = async (props: { title: string; instructions: string }) => {
      const [made] = await managerTurn({
        launched,
        conversationId: manager.id,
        calls: [
          {
            tool: 'handoff_create',
            args: {
              initiativeId,
              title: props.title,
              revision: { objective: props.title, instructions: props.instructions },
            },
          },
        ],
      })
      const id = (made as { handoff: { id: string } }).handoff.id
      await managerTurn({
        launched,
        conversationId: manager.id,
        calls: [{ tool: 'handoff_dispatch', args: { id } }],
      })
      return id
    }
    /** The open clarification of a handoff, once it has the given status. */
    const clarificationOf = async (handoffId: string, status: string) => {
      await expect
        .poll(async () => (await view(handoffId)).clarifications.at(-1)?.status, {
          timeout: 60_000,
        })
        .toBe(status)
      return (await view(handoffId)).clarifications.at(-1)!
    }
    /** Waits for the Manager's own reply after the latest delivered turn of a kind. */
    const managerRepliedTo = async (kind: string, count: number) => {
      await expect
        .poll(
          async () => {
            const messages = (await conversationOf(launched, manager.id)).messages
            const delivered = messages.filter((message) => message.handoff?.kind === kind)
            if (delivered.length < count) return false
            const last = messages
              .map((message) => message.handoff?.kind)
              .lastIndexOf(kind)
            return messages
              .slice(last + 1)
              .some((message) => message.role === 'agent' && !message.handoff)
          },
          { timeout: 60_000 },
        )
        .toBe(true)
    }

    // Workflow A: a routine question, answered by the Manager, resumes the same run.
    const indexId = await dispatch({
      title: 'Add the events index',
      instructions:
        'Add an index for the events table.\nask-manager:Which index name should I use for the events table?',
    })
    const question = await clarificationOf(indexId, 'awaiting_manager')
    await managerRepliedTo('clarification_request', 1)
    // Asking is waiting on the Manager, not something that needs the person.
    const attention = await launched.api<{ summary: { attention: number } }>({
      path: '/api/handoffs/overview?filter=attention',
    })
    expect(attention.summary.attention).toBe(0)
    await openConversation(manager.id)
    await expect(
      window.getByText(/Question from the implementation agent · Add the events index/),
    ).toBeVisible()
    await shot(window, 'p5-1-question-in-manager')

    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_clarification_respond',
          args: { clarificationId: question.id, answer: 'Use events_project_time.' },
        },
      ],
    })
    await managerRepliedTo('report', 1)
    const answered = await details(indexId)
    expect(answered.runs).toHaveLength(1)
    expect(answered.revisions).toHaveLength(1)
    expect(answered.runs[0].status).toBe('completed')
    expect(answered.handoff.status).toBe('awaiting_review')
    const implementationId = answered.runs[0].destinationConversationId!
    const implementation = await conversationOf(launched, implementationId)
    const answer = implementation.messages.find(
      (message) => message.handoff?.kind === 'clarification_response',
    )
    expect(answer?.text).toContain(
      'The Manager conversation wrote this answer; the user did not type it.',
    )
    expect(answer?.text).toContain('Use events_project_time.')
    expect((await view(indexId)).clarifications[0].status).toBe('resolved')
    await openConversation(implementationId)
    await expect(
      window.getByText(/Answer from the Manager · Add the events index/),
    ).toBeVisible()
    await shot(window, 'p5-2-answer-in-implementation')

    // Workflow D: a structured review with required corrections reaches the next revision.
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_review',
          args: {
            id: indexId,
            decision: 'changes_requested',
            feedback: 'The tests were not run.',
            criteria: [
              { criterion: 'Index', status: 'unverified', source: 'agent_reported' },
            ],
            requiredCorrections: ['Run npm run test and report its result.'],
          },
        },
        {
          tool: 'handoff_revise',
          args: {
            id: indexId,
            expectedRevision: 1,
            revision: {
              objective: 'Add the events index',
              instructions: 'Run the tests and report their result.',
            },
          },
        },
        { tool: 'handoff_dispatch', args: { id: indexId } },
      ],
    })
    await managerRepliedTo('report', 2)
    const revised = (await conversationOf(launched, implementationId)).messages
      .filter((message) => message.handoff?.kind === 'instructions')
      .at(-1)
    expect(revised?.text).toContain('Run npm run test and report its result.')
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [{ tool: 'handoff_review', args: { id: indexId, decision: 'accepted' } }],
    })
    expect((await details(indexId)).handoff.status).toBe('accepted')
    expect((await view(indexId)).reviews.map((review) => review.decision)).toEqual([
      'changes_requested',
      'accepted',
    ])

    // Workflow B: the Manager escalates; the person decides once, from the card.
    const dropId = await dispatch({
      title: 'Retire the legacy table',
      instructions:
        'Retire the legacy events table.\nask-manager:Should I drop the legacy events table or keep it read-only?',
    })
    const consequential = await clarificationOf(dropId, 'awaiting_manager')
    await managerRepliedTo('clarification_request', 2)
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_clarification_escalate',
          args: {
            clarificationId: consequential.id,
            reason: 'Dropping data cannot be undone.',
            recommendation: 'Keep it read-only.',
            alternatives: ['Drop it', 'Keep it read-only'],
          },
        },
      ],
    })
    await openConversation(manager.id)
    const decisionCard = window.getByTestId('clarification-decision-card')
    await expect(decisionCard).toBeVisible({ timeout: 15_000 })
    await expect(
      decisionCard.getByText(/Should I drop the legacy events table/),
    ).toBeVisible()
    const attentionNow = await launched.api<{ summary: { attention: number } }>({
      path: '/api/handoffs/overview?filter=attention',
    })
    expect(attentionNow.summary.attention, 'an escalated decision counts once').toBe(1)
    await shot(window, 'p5-3-decision-card')

    // An agent-reachable HTTP call cannot decide: it has no host token.
    const forged = await fetch(
      `${launched.serverUrl}/api/handoffs/clarifications/${consequential.id}/decision`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          confirmHuman: true,
          decidedBy: 'Agent',
          note: 'Drop it.',
        }),
      },
    )
    expect(forged.ok).toBe(false)

    await decisionCard.getByLabel('Keep it read-only').click()
    await answerDialog({ launched, button: 1 })
    await decisionCard.getByRole('button', { name: 'Send decision' }).click()
    await expect
      .poll(() => askedDialogs(launched))
      .toContain('Send this decision to the Manager?')
    const decided = await clarificationOf(dropId, 'awaiting_manager')
    expect(decided.decision?.choice).toBe('Keep it read-only')
    expect(decided.decision?.decidedBy.trusted).toBe(true)
    await expect(decisionCard).toHaveCount(0, { timeout: 15_000 })

    // The decision goes back to the Manager as a turn; its answer resumes the run.
    await managerRepliedTo('clarification_request', 3)
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_clarification_respond',
          args: {
            clarificationId: consequential.id,
            answer: 'Keep it read-only, as the user decided.',
          },
        },
      ],
    })
    await managerRepliedTo('report', 3)
    const resumed = await details(dropId)
    expect(resumed.runs).toHaveLength(1)
    expect(resumed.runs[0].status).toBe('completed')
    await openConversation(manager.id)
    await shot(window, 'p5-4-manager-after-decision')

    // Workflow E: revoking during an open question ends the run; a late answer is refused.
    const lateId = await dispatch({
      title: 'Vacuum the table',
      instructions: 'Vacuum the events table.\nask-manager:May I run VACUUM FULL now?',
    })
    const pending = await clarificationOf(lateId, 'awaiting_manager')
    await managerRepliedTo('clarification_request', 4)
    await openConversation(manager.id)
    await answerDialog({ launched, button: 1 })
    await window
      .getByTestId('initiative-authorization-card')
      .getByRole('button', { name: 'Revoke' })
      .click()
    await expect.poll(initiativeStatus, { timeout: 15_000 }).not.toBe('authorized')
    await clarificationOf(lateId, 'cancelled')
    const repliesBefore = (await repliesOf(launched, manager.id)).length
    await launched.api({
      path: `/api/agent-conversations/${manager.id}/messages`,
      body: {
        message: JSON.stringify({
          calls: [
            {
              server: 'agent-center-handoffs',
              tool: 'handoff_clarification_respond',
              args: { clarificationId: pending.id, answer: 'Yes.' },
            },
          ],
        }),
      },
    })
    await expect
      .poll(async () => (await repliesOf(launched, manager.id)).length, {
        timeout: 30_000,
      })
      .toBeGreaterThan(repliesBefore)
    const late = JSON.parse((await repliesOf(launched, manager.id)).at(-1)!.text) as {
      results: { isError: boolean }[]
    }
    expect(late.results[0].isError).toBe(true)
    const ended = await details(lateId)
    expect(ended.runs.every((run) => run.status !== 'running')).toBe(true)
  })
})
