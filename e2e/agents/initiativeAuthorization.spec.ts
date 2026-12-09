import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { connectClaude, E2E_AGENT_MODEL } from '../fixtures/connectClaude/connectClaude'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

/**
 * The basic Phase 2 workflow end to end in the desktop app, on the
 * deterministic fake Claude Code CLI (not proof that real providers work):
 * a built-in Manager drafts an initiative through its own handoff tools, the
 * person authorizes it from the card through main's native confirmation, the
 * Manager dispatches a handoff, Agent Center creates the Task conversation and
 * delivers the instructions, the implementation agent reports through its
 * tools, and the report comes back to the Manager as a turn. A requested
 * change runs again in the same implementation conversation. Nobody copies a
 * message between conversations.
 */

type Initiative = { id: string; status: string }
type Message = { role: string; text: string; handoff?: { kind: string } }
type Conversation = { id: string; typeId: string; messages: Message[] }
type HandoffDetails = {
  handoff: { status: string }
  runs: { status: string; destinationConversationId: string | null }[]
}
type AgentReply = { results?: { tool: string; isError: boolean; text: string }[] }

const shots = process.env.E2E_SCREENSHOT_DIR

async function shot(window: Page, name: string): Promise<void> {
  if (shots) await window.screenshot({ path: join(shots, `${name}.png`) })
}

const toolCalls = (calls: { tool: string; args?: unknown }[]) =>
  JSON.stringify({
    calls: calls.map((call) => ({ server: 'agent-center-handoffs', ...call })),
  })

const conversationOf = (launched: LaunchedApp, id: string) =>
  launched
    .api<{ conversation: Conversation }>({ path: `/api/agent-conversations/${id}` })
    .then((body) => body.conversation)

/** The agent's own replies, without Agent Center's handoff notices. */
const repliesOf = async (launched: LaunchedApp, id: string) =>
  (await conversationOf(launched, id)).messages.filter(
    (message) => message.role === 'agent' && !message.handoff,
  )

/** Sends the fake Manager one scripted turn and returns its tool results. */
async function managerTurn(props: {
  launched: LaunchedApp
  conversationId: string
  calls: { tool: string; args?: unknown }[]
}) {
  const before = (await repliesOf(props.launched, props.conversationId)).length
  await props.launched.api({
    path: `/api/agent-conversations/${props.conversationId}/messages`,
    body: { message: toolCalls(props.calls) },
  })
  await expect
    .poll(async () => (await repliesOf(props.launched, props.conversationId)).length, {
      timeout: 30_000,
    })
    .toBeGreaterThan(before)
  const reply = (await repliesOf(props.launched, props.conversationId)).at(-1)!
  const parsed = JSON.parse(reply.text) as AgentReply
  return (parsed.results ?? []).map((result) => {
    expect(result.isError, result.text).toBe(false)
    return JSON.parse(result.text)
  })
}

/** Answers main's next native confirmation with the given button and records what it asked. */
async function answerDialog(props: { launched: LaunchedApp; button: 0 | 1 }) {
  await props.launched.app.evaluate(({ dialog }, button) => {
    const asked = ((globalThis as { __askedDialogs?: string[] }).__askedDialogs ??= [])
    dialog.showMessageBox = (async (...args: unknown[]) => {
      const options = args.at(-1) as { message: string }
      asked.push(options.message)
      return { response: button, checkboxChecked: false }
    }) as unknown as typeof dialog.showMessageBox
  }, props.button)
  // The channel only answers the focused project window, and another app may
  // hold the focus while tests run.
  await expect
    .poll(
      () =>
        props.launched.app.evaluate(({ app, BrowserWindow }) => {
          const window = BrowserWindow.getAllWindows().find((item) => item.isVisible())
          if (!window?.isFocused()) {
            app.focus({ steal: true })
            window?.focus()
          }
          return Boolean(window?.isFocused())
        }),
      { message: 'the project window has the focus' },
    )
    .toBe(true)
}

const askedDialogs = (launched: LaunchedApp) =>
  launched.app.evaluate(
    () => (globalThis as { __askedDialogs?: string[] }).__askedDialogs ?? [],
  )

test.describe('the Manager workflow through the desktop host', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    // The card is new renderer code, so serve the renderer from source.
    launched = (await launchApp({ env: { AGENT_CENTER_SOURCE: '1' } })).launched
    await connectClaude({ launched })
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('authorize an initiative, dispatch a handoff, and get the report back', async () => {
    test.setTimeout(240_000)
    const { window } = launched

    // 1. A Manager conversation exists.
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

    // 2. The Manager proposes an initiative. A draft is not shown yet.
    const [created] = await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'initiative_create',
          args: {
            title: 'Add a changelog',
            objective: 'Keep a changelog.',
            scope: { scope: 'Add CHANGELOG.md.', requirements: ['Create the file'] },
          },
        },
      ],
    })
    const initiativeId = (created as { initiative: Initiative }).initiative.id
    await openConversation(manager.id)
    const card = window.getByTestId('initiative-authorization-card')
    await expect(card).toHaveCount(0)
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

    // An agent-reachable HTTP call cannot authorize: it has no host token.
    const forged = await fetch(
      `${new URL(window.url()).origin}/api/initiatives/${initiativeId}/authorize`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          confirmHuman: true,
          authorizedBy: 'Agent',
          expectedScopeVersion: 1,
        }),
      },
    )
    expect(forged.ok).toBe(false)

    // The open card picks up the Manager's request without a reload. The
    // Manager's tools run in the runtime supervisor, outside live updates.
    await expect(card).toBeVisible({ timeout: 10_000 })
    await expect(card.getByText('Add a changelog')).toBeVisible()
    await expect(card.getByText('Awaiting authorization')).toBeVisible()
    await shot(window, '1-initiative-authorization-card')

    const status = async () =>
      (
        await launched.api<{ initiative: Initiative }>({
          path: `/api/initiatives/${initiativeId}`,
        })
      ).initiative.status

    // 3. Authorization goes through the trusted desktop boundary. Cancelling
    // the native dialog changes nothing.
    await answerDialog({ launched, button: 0 })
    await card.getByRole('button', { name: 'Authorize' }).click()
    await expect
      .poll(() => askedDialogs(launched), { message: 'native dialogs shown' })
      .toEqual(['Authorize “Add a changelog”?'])
    expect(await status()).toBe('awaiting_authorization')

    // Confirming authorizes, recorded as a trusted host decision.
    await answerDialog({ launched, button: 1 })
    await card.getByRole('button', { name: 'Authorize' }).click()
    await expect.poll(status, { timeout: 15_000 }).toBe('authorized')
    const details = await launched.api<{
      authorizations: { authorizedBy: { trusted?: boolean } }[]
    }>({ path: `/api/initiatives/${initiativeId}` })
    expect(details.authorizations.at(-1)?.authorizedBy.trusted).toBe(true)
    await expect(card.getByText('Authorized')).toBeVisible({ timeout: 10_000 })

    // Pause needs no confirmation; resume asks again.
    await card.getByRole('button', { name: 'Pause' }).click()
    await expect.poll(status, { timeout: 15_000 }).toBe('paused')
    await card.getByRole('button', { name: 'Resume' }).click()
    await expect.poll(status, { timeout: 15_000 }).toBe('authorized')
    expect((await askedDialogs(launched)).at(-1)).toBe('Resume “Add a changelog”?')
    await shot(window, '2-initiative-authorized')

    // 4. The Manager creates and dispatches a handoff, naming no conversation.
    const [handoffCreated] = await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_create',
          args: {
            initiativeId,
            title: 'Write the changelog',
            revision: {
              objective: 'Add CHANGELOG.md.',
              instructions: 'Create CHANGELOG.md with an Unreleased section.',
            },
          },
        },
      ],
    })
    const handoffId = (handoffCreated as { handoff: { id: string } }).handoff.id
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [{ tool: 'handoff_dispatch', args: { id: handoffId } }],
    })

    const handoff = () =>
      launched.api<HandoffDetails>({ path: `/api/handoffs/${handoffId}` })
    const reportsInManager = async () =>
      (await conversationOf(launched, manager.id)).messages.filter(
        (message) => message.handoff?.kind === 'report',
      ).length
    /** Waits for a report and for the Manager's own turn on it. */
    const managerReviewed = async (reports: number) => {
      await expect.poll(reportsInManager, { timeout: 60_000 }).toBe(reports)
      await expect
        .poll(
          async () => {
            const messages = (await conversationOf(launched, manager.id)).messages
            const report = messages
              .map((message) => message.handoff?.kind)
              .lastIndexOf('report')
            return messages
              .slice(report + 1)
              .some((message) => message.role === 'agent' && !message.handoff)
          },
          { timeout: 30_000 },
        )
        .toBe(true)
    }

    // 5–8. Agent Center creates a Task conversation, the implementation agent
    // receives the instructions and reports, and the report reaches the Manager.
    await managerReviewed(1)
    const first = await handoff()
    expect(first.runs).toHaveLength(1)
    expect(first.runs[0].status).toBe('completed')
    expect(first.handoff.status).toBe('awaiting_review')
    const implementationId = first.runs[0].destinationConversationId!
    expect(implementationId).toBeTruthy()
    expect(implementationId).not.toBe(manager.id)
    const implementation = await conversationOf(launched, implementationId)
    expect(implementation.typeId).toBe('task')
    const instructions = implementation.messages.find(
      (message) => message.handoff?.kind === 'instructions',
    )
    expect(instructions?.role).toBe('user')
    expect(instructions?.text).toContain(
      'Create CHANGELOG.md with an Unreleased section.',
    )
    const reportMessage = (await conversationOf(launched, manager.id)).messages.find(
      (message) => message.handoff?.kind === 'report',
    )
    expect(reportMessage?.text).toContain('Fake Claude implemented the handoff.')

    // The Manager thread shows where the report came from and links to the work.
    await openConversation(manager.id)
    await expect(
      window.getByText('Implementation report · Write the changelog (completed)'),
    ).toBeVisible()
    await window
      .getByText('Implementation report · Write the changelog (completed)')
      .scrollIntoViewIfNeeded()
    await shot(window, '3-report-in-manager')
    await openConversation(implementationId)
    await expect(
      window.getByText(/^Instructions:\s+Create CHANGELOG\.md with an Unreleased/),
    ).toBeVisible()
    await window
      .getByText(/^Instructions:\s+Create CHANGELOG\.md with an Unreleased/)
      .scrollIntoViewIfNeeded()
    await shot(window, '4-implementation-instructions')

    // 9. The Manager reviews: a requested change runs again in the same conversation.
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_review',
          args: {
            id: handoffId,
            decision: 'changes_requested',
            feedback: 'Add a 0.1.0 section too.',
          },
        },
      ],
    })
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_revise',
          args: {
            id: handoffId,
            expectedRevision: 1,
            revision: {
              objective: 'Add CHANGELOG.md.',
              instructions:
                'Create CHANGELOG.md with an Unreleased section and a 0.1.0 section.',
            },
          },
        },
        { tool: 'handoff_dispatch', args: { id: handoffId } },
      ],
    })
    await managerReviewed(2)
    const second = await handoff()
    expect(second.runs).toHaveLength(2)
    expect(
      second.runs.map((run) => run.destinationConversationId),
      'the revision reuses the implementation conversation',
    ).toEqual([implementationId, implementationId])
    expect(
      (await conversationOf(launched, implementationId)).messages.filter(
        (message) => message.handoff?.kind === 'instructions',
      ),
    ).toHaveLength(2)
    expect(
      (await conversationOf(launched, implementationId)).messages
        .filter((message) => message.handoff?.kind === 'instructions')
        .at(-1)?.text,
    ).toContain('and a 0.1.0 section.')

    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [{ tool: 'handoff_review', args: { id: handoffId, decision: 'accepted' } }],
    })
    expect((await handoff()).handoff.status).toBe('accepted')
    await openConversation(manager.id)
    await shot(window, '5-manager-after-review')
  })
})
