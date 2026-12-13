import { expect } from '@playwright/test'

import type { LaunchedApp } from '../launchApp/launchApp'

/**
 * Helpers for driving the deterministic fake Claude CLI as a Manager: a user
 * message that is a JSON list of handoff tool calls makes the fake agent call
 * those tools and reply with their results.
 */

export type Initiative = { id: string; status: string }
export type Message = { role: string; text: string; handoff?: { kind: string } }
export type Conversation = { id: string; typeId: string; messages: Message[] }
export type HandoffDetails = {
  handoff: { status: string }
  runs: { status: string; destinationConversationId: string | null }[]
}
export type AgentReply = { results?: { tool: string; isError: boolean; text: string }[] }

export const toolCalls = (calls: { tool: string; args?: unknown }[]) =>
  JSON.stringify({
    calls: calls.map((call) => ({ server: 'agent-center-handoffs', ...call })),
  })

export const conversationOf = (launched: LaunchedApp, id: string) =>
  launched
    .api<{ conversation: Conversation }>({ path: `/api/agent-conversations/${id}` })
    .then((body) => body.conversation)

/** The agent's own replies, without Agent Center's handoff notices. */
export const repliesOf = async (launched: LaunchedApp, id: string) =>
  (await conversationOf(launched, id)).messages.filter(
    (message) => message.role === 'agent' && !message.handoff,
  )

/** Sends the fake Manager one scripted turn and returns its tool results. */
export async function managerTurn(props: {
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
export async function answerDialog(props: { launched: LaunchedApp; button: 0 | 1 }) {
  await props.launched.app.evaluate(({ dialog }, button) => {
    const asked = ((globalThis as { __askedDialogs?: string[] }).__askedDialogs ??= [])
    dialog.showMessageBox = (async (...args: unknown[]) => {
      const options = args.at(-1) as { message: string }
      asked.push(options.message)
      return { response: button, checkboxChecked: false }
    }) as unknown as typeof dialog.showMessageBox
  }, props.button)
  await focusProjectWindow({ launched: props.launched })
}

/**
 * The host's trusted channel only answers the focused project window, and
 * another app may hold the focus while tests run.
 */
export async function focusProjectWindow(props: { launched: LaunchedApp }) {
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

export const askedDialogs = (launched: LaunchedApp) =>
  launched.app.evaluate(
    () => (globalThis as { __askedDialogs?: string[] }).__askedDialogs ?? [],
  )
