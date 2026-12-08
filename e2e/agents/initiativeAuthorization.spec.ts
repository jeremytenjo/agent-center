import { expect, test } from '@playwright/test'

import { connectClaude, E2E_AGENT_MODEL } from '../fixtures/connectClaude/connectClaude'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

/**
 * The trusted desktop channel end to end: a built-in Manager drafts an
 * initiative through its own handoff tools, the person authorizes it from the
 * card, main shows the native confirmation, and only a confirmed answer
 * reaches the API with the host token.
 */

type Initiative = { id: string; status: string }
type AgentReply = {
  results?: { tool: string; isError: boolean; text: string }[]
}

const toolCalls = (calls: { tool: string; args?: unknown }[]) =>
  JSON.stringify({
    calls: calls.map((call) => ({ server: 'agent-center-handoffs', ...call })),
  })

/** Sends the fake Manager one scripted turn and returns its tool results. */
async function managerTurn(props: {
  launched: LaunchedApp
  conversationId: string
  calls: { tool: string; args?: unknown }[]
}) {
  const path = `/api/agent-conversations/${props.conversationId}`
  const before = await replies({ launched: props.launched, path })
  await props.launched.api({
    path: `${path}/messages`,
    body: { message: toolCalls(props.calls) },
  })
  await expect
    .poll(async () => (await replies({ launched: props.launched, path })).length, {
      timeout: 30_000,
    })
    .toBeGreaterThan(before.length)
  const reply = (await replies({ launched: props.launched, path })).at(-1)!
  const parsed = JSON.parse(reply) as AgentReply
  return (parsed.results ?? []).map((result) => {
    expect(result.isError, result.text).toBe(false)
    return JSON.parse(result.text)
  })
}

async function replies(props: { launched: LaunchedApp; path: string }) {
  const { conversation } = await props.launched.api<{
    conversation: { messages: { role: string; text: string }[] }
  }>({ path: props.path })
  return conversation.messages
    .filter((message) => message.role === 'agent')
    .map((message) => message.text)
}

/** Answers main's next native confirmation with the given button and records what it asked. */
async function answerDialog(props: { launched: LaunchedApp; button: 0 | 1 }) {
  await props.launched.app.evaluate(({ dialog, BrowserWindow }, button) => {
    const asked = ((globalThis as { __askedDialogs?: string[] }).__askedDialogs ??= [])
    dialog.showMessageBox = (async (...args: unknown[]) => {
      const options = args.at(-1) as { message: string }
      asked.push(options.message)
      return { response: button, checkboxChecked: false }
    }) as unknown as typeof dialog.showMessageBox
    // The channel only answers the focused project window.
    BrowserWindow.getAllWindows()[0]?.focus()
  }, props.button)
}

const askedDialogs = (launched: LaunchedApp) =>
  launched.app.evaluate(
    () => (globalThis as { __askedDialogs?: string[] }).__askedDialogs ?? [],
  )

test.describe('initiative authorization through the desktop host', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    // The card is new renderer code, so serve the renderer from source.
    launched = (await launchApp({ env: { AGENT_CENTER_SOURCE: '1' } })).launched
    await connectClaude({ launched })
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('the card authorizes only after the native confirmation', async () => {
    const { window } = launched
    const { conversation: manager } = await launched.api<{
      conversation: { id: string }
    }>({
      path: '/api/agent-conversations',
      body: { typeId: 'manager', title: 'Coordinate', ...E2E_AGENT_MODEL },
    })
    const [created] = await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'initiative_create',
          args: {
            title: 'Add a changelog',
            objective: 'Keep a changelog.',
            scope: {
              scope: 'Add CHANGELOG.md.',
              requirements: ['Create the file'],
            },
          },
        },
      ],
    })
    const initiativeId = (created as { initiative: Initiative }).initiative.id
    // A draft is not shown yet. The Manager's tool calls run in the runtime
    // supervisor, outside this server's live updates.
    await window.goto(`${launched.serverUrl}/#/?conversation=${manager.id}`)
    await expect(
      window.getByRole('textbox', { name: 'Message this agent' }),
    ).toBeVisible()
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

    // The open card picked up the Manager's request without a reload.
    await expect(card).toBeVisible({ timeout: 10_000 })
    await expect(card.getByText('Add a changelog')).toBeVisible()
    await expect(card.getByText('Awaiting authorization')).toBeVisible()

    const status = async () =>
      (
        await launched.api<{ initiative: Initiative }>({
          path: `/api/initiatives/${initiativeId}`,
        })
      ).initiative.status

    // Cancelling the native dialog changes nothing.
    await answerDialog({ launched, button: 0 })
    await card.getByRole('button', { name: 'Authorize' }).click()
    await expect
      .poll(() => askedDialogs(launched))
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
  })
})
