import { userInfo } from 'node:os'

import { dialog, type BrowserWindow } from 'electron'
import { z } from 'zod'

import { ipcRouteFor } from '../ipcRoutes/ipcRoute'

/**
 * The trusted path for a person's decisions about an initiative. The renderer
 * asks; this process checks the request came from the focused project page,
 * shows a native confirmation for actions that grant or restore authority,
 * and calls the local API with the host token, which agents never hold. There
 * is no fallback: outside the desktop app these actions are unavailable.
 */

type HostTarget = {
  window: BrowserWindow
  serverUrl?: string
  publishingHostToken?: string
  closing?: boolean
}

const initiativeControlSchema = z.strictObject({
  action: z.enum(['authorize', 'pause', 'resume', 'revoke', 'cancel']),
  initiativeId: z.string().uuid(),
  /** The scope version the person saw; authorizing any other version fails. */
  expectedScopeVersion: z.number().int().min(1).optional(),
  reason: z.string().trim().max(2_000).optional(),
})

/** The person's decision on a question the Manager escalated to them. */
const decisionControlSchema = z.strictObject({
  action: z.literal('decide'),
  clarificationId: z.string().uuid(),
  choice: z.string().trim().min(1).max(500).optional(),
  note: z.string().trim().min(1).max(4_000).optional(),
})

const conversationId = z
  .string()
  .regex(/^[A-Za-z0-9-]+$/)
  .max(200)

/**
 * The person's answer to a provider approval or native question of a
 * conversation. The click in the focused app page is the person's act, as
 * it always was; the host token only keeps agents that reach the local API
 * from answering for them (see assertPersonAnswersHandoffRun).
 */
const approvalControlSchema = z.strictObject({
  action: z.literal('approve'),
  conversationId,
  approvalId: z.string().min(1).max(500),
  decision: z.enum(['accept', 'acceptForSession', 'decline']),
})
const answerControlSchema = z.strictObject({
  action: z.literal('answer'),
  conversationId,
  questionId: z
    .string()
    .regex(/^[A-Za-z0-9-]+$/)
    .max(200),
  /** Validated by the API route that receives it. */
  answer: z.unknown(),
})

export const handoffControlInputSchema = z.discriminatedUnion('action', [
  initiativeControlSchema,
  decisionControlSchema,
  approvalControlSchema,
  answerControlSchema,
])

export type HandoffControlInput = z.infer<typeof handoffControlInputSchema>

type Initiative = {
  title: string
  objective: string
  status: string
  currentScopeVersion: number
}

const confirmations: Partial<
  Record<
    z.infer<typeof initiativeControlSchema>['action'],
    { verb: string; detail: string }
  >
> = {
  authorize: {
    verb: 'Authorize',
    detail:
      'The Manager may create, dispatch, and review handoffs inside this exact scope version. It cannot merge, deploy, or approve features.',
  },
  resume: {
    verb: 'Resume',
    detail: 'The Manager may continue dispatching handoffs inside the authorized scope.',
  },
  revoke: {
    verb: 'Revoke',
    detail: 'Work stops and the Manager needs a new authorization to continue.',
  },
  cancel: {
    verb: 'Cancel',
    detail:
      'The initiative closes and its open handoffs are cancelled. This cannot be undone.',
  },
}

function personName(): string {
  try {
    return userInfo().username || 'Desktop user'
  } catch {
    return 'Desktop user'
  }
}

const NOT_FOCUSED = 'Open and focus Agent Center to answer this.'

export const handoffControlRoute = ipcRouteFor<HostTarget>()({
  channel: 'handoffs:control',
  mode: 'invoke',
  sender: 'appFrame',
  denied: NOT_FOCUSED,
  args: [z.unknown()],
  handle: async ({ target, event, args: [raw] }) => {
    if (
      !target.publishingHostToken ||
      !target.serverUrl ||
      event.senderFrame !== event.sender.mainFrame ||
      !target.window.isFocused()
    )
      throw new Error(NOT_FOCUSED)
    const input = handoffControlInputSchema.parse(raw)
    const url = target.serverUrl
    const key = target.publishingHostToken
    const stillSame = () =>
      target.serverUrl === url && target.publishingHostToken === key && !target.closing
    const call = async (args: { method: string; path: string; body?: unknown }) => {
      const response = await fetch(url + args.path, {
        method: args.method,
        headers: {
          'content-type': 'application/json',
          'x-agent-center-host': key,
        },
        ...(args.body === undefined ? {} : { body: JSON.stringify(args.body) }),
        signal: AbortSignal.timeout(15_000),
      })
      const result = await response.json()
      if (!response.ok)
        throw new Error(result.error?.message ?? 'The initiative action failed.')
      return result
    }

    if (input.action === 'approve' || input.action === 'answer') {
      const conversation = `/api/agent-conversations/${encodeURIComponent(input.conversationId)}`
      return input.action === 'approve'
        ? call({
            method: 'POST',
            path: `${conversation}/approvals/${encodeURIComponent(input.approvalId)}`,
            body: { decision: input.decision },
          })
        : call({
            method: 'POST',
            path: `${conversation}/questions/${encodeURIComponent(input.questionId)}`,
            body: input.answer,
          })
    }

    if (input.action === 'decide') {
      if (!input.choice && !input.note)
        throw new Error('Choose an option or write a decision.')
      const path = `/api/handoffs/clarifications/${input.clarificationId}`
      const { clarification } = (await call({ method: 'GET', path })) as {
        clarification: { question: string; status: string }
      }
      if (clarification.status !== 'awaiting_user')
        throw new Error('This question no longer waits for your decision.')
      if (!stillSame())
        throw new Error('The project changed before the action was confirmed.')
      const answer = await dialog.showMessageBox(target.window, {
        type: 'question',
        message: 'Send this decision to the Manager?',
        detail: `${clarification.question.slice(0, 600)}\n\nYour decision: ${[input.choice, input.note].filter(Boolean).join(' — ').slice(0, 600)}\n\nThe Manager answers the implementation agent from it. A decision does not authorize new scope.`,
        buttons: ['Cancel', 'Send decision'],
        defaultId: 0,
        cancelId: 0,
      })
      if (answer.response !== 1) return { cancelled: true }
      if (!stillSame())
        throw new Error('The project changed before the action was confirmed.')
      return call({
        method: 'POST',
        path: `${path}/decision`,
        body: {
          confirmHuman: true,
          decidedBy: personName(),
          ...(input.choice ? { choice: input.choice } : {}),
          ...(input.note ? { note: input.note } : {}),
        },
      })
    }

    const base = `/api/initiatives/${input.initiativeId}`
    const confirmation = confirmations[input.action]
    if (confirmation) {
      const { initiative } = (await call({ method: 'GET', path: base })) as {
        initiative: Initiative
      }
      if (
        input.action === 'authorize' &&
        input.expectedScopeVersion !== initiative.currentScopeVersion
      )
        throw new Error('The scope changed. Review the new scope before authorizing.')
      if (!stillSame())
        throw new Error('The project changed before the action was confirmed.')
      const answer = await dialog.showMessageBox(target.window, {
        type: 'question',
        message: `${confirmation.verb} “${initiative.title}”?`,
        detail: `${initiative.objective}\n\n${confirmation.detail}`,
        buttons: ['Cancel', confirmation.verb],
        defaultId: 0,
        cancelId: 0,
      })
      if (answer.response !== 1) return { cancelled: true }
      if (!stillSame())
        throw new Error('The project changed before the action was confirmed.')
    }

    const name = personName()
    return input.action === 'authorize'
      ? call({
          method: 'POST',
          path: `${base}/authorize`,
          body: {
            confirmHuman: true,
            authorizedBy: name,
            expectedScopeVersion: input.expectedScopeVersion,
          },
        })
      : call({
          method: 'POST',
          path: `${base}/${input.action}`,
          body: {
            confirmHuman: true,
            actedBy: name,
            ...(input.reason ? { reason: input.reason } : {}),
          },
        })
  },
})
