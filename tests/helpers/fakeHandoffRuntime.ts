import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createAgentConversation } from '../../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { authorizeInitiative } from '../../src/modules/handoffs/core/initiativeAuthorization/initiativeAuthorization'
import { requestInitiativeAuthorization } from '../../src/modules/handoffs/core/initiatives/initiatives'
import {
  configureHandoffCredentials,
  issueHandoffCredential,
} from '../../src/modules/handoffs/server/handoffCredentials/handoffCredentials'
import { executeHandoffTool } from '../../src/modules/handoffs/server/handoffToolExecutor/handoffToolExecutor'
import type { HandoffRuntimePort } from '../../src/modules/handoffs/server/handoffCoordinator/utils/handoffRuntimePort'
import { MANAGER_AGENT_TYPE_ID } from '../../src/schemas/agentType.schema'
import type { ConversationHandoffMarker } from '../../src/schemas/handoff.schema'

/**
 * A deterministic stand-in for the runtime supervisor and the agents it runs.
 * `send` records the delivered message the way the runner does (a user
 * message carrying the handoff marker), then plays the agent's turn with a
 * scripted behavior that calls the real handoff tools with the conversation's
 * real credential.
 */

export type ScriptedTurn = (props: {
  conversationId: string
  message: string
  handoff: ConversationHandoffMarker
  tool: (args: {
    role: 'manager' | 'implementation'
    tool: string
    input: unknown
  }) => Promise<{
    ok: boolean
    result?: any
    error?: { code: string; message: string }
  }>
}) => Promise<{ reply: string | null; error?: string }>

export async function configureTestCredentials(): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-handoff-credentials-'))
  configureHandoffCredentials({
    directory: join(directory, 'credentials'),
    socketPath: join(directory, 'h.sock'),
  })
}

export async function callTool(props: {
  root: string
  conversationId: string
  role: 'manager' | 'implementation'
  tool: string
  input: unknown
}) {
  const issued = issueHandoffCredential({
    root: props.root,
    conversationId: props.conversationId,
    role: props.role,
  })
  if (!issued) throw new Error('Handoff credentials are not configured.')
  const credential = readFileSync(issued.file, 'utf8').trim()
  const { response } = await executeHandoffTool({
    root: props.root,
    credential,
    tool: props.tool,
    input: props.input,
  })
  return response.ok
    ? { ok: true, result: response.result as any }
    : { ok: false, error: response.error }
}

export function createFakeRuntime(props: {
  root: string
  turns: { implementation: ScriptedTurn; manager: ScriptedTurn }
}) {
  const locks = new Map<string, Promise<unknown>>()
  const busy = new Set<string>()
  const sent: { conversationId: string; handoff: ConversationHandoffMarker }[] = []
  const stopped: string[] = []
  const runtimeErrors = new Map<string, string>()
  /**
   * What a conversation is waiting on: a provider question (an object with a
   * `questions` array) or a permission request (anything else).
   */
  const waiting = new Map<string, unknown>()
  /** Answers given to provider questions, in order. */
  const answered: { conversationId: string; questionId: string; answer: unknown }[] = []
  /** Conversations whose workspace reports busy, with the reason. */
  const workspaceBusy = new Map<string, string>()
  const isQuestion = (value: unknown): boolean =>
    Boolean(value && Array.isArray((value as { questions?: unknown }).questions))

  const port: HandoffRuntimePort = {
    withConversationLock: async (conversationId, action) => {
      const previous = locks.get(conversationId) ?? Promise.resolve()
      const next = previous.then(action, action)
      locks.set(
        conversationId,
        next.catch(() => undefined),
      )
      return next
    },
    inspect: async (conversationId) => ({
      busy: busy.has(conversationId),
      ownershipUncertain: false,
      runtimeError: runtimeErrors.get(conversationId) ?? null,
      question: isQuestion(waiting.get(conversationId))
        ? waiting.get(conversationId)
        : null,
      approval:
        waiting.has(conversationId) && !isQuestion(waiting.get(conversationId))
          ? waiting.get(conversationId)
          : null,
    }),
    checkWorkspace: async ({ conversationId }) =>
      conversationId && workspaceBusy.has(conversationId)
        ? { busy: true, reason: workspaceBusy.get(conversationId) }
        : { busy: false },
    answerQuestion: async ({ conversationId, questionId, answer, handoff }) => {
      const pending = waiting.get(conversationId) as { id?: string } | undefined
      if (!isQuestion(pending) || pending?.id !== questionId)
        throw new Error('This question is no longer pending.')
      waiting.delete(conversationId)
      answered.push({ conversationId, questionId, answer })
      await appendAgentConversationMessages({
        root: props.root,
        id: conversationId,
        messages: [
          {
            role: 'user',
            text: 'Answered',
            answers: [{ question: 'q', answer: JSON.stringify(answer) }],
            ...(handoff ? { handoff } : {}),
          },
        ],
      })
      return { ok: true }
    },
    send: async ({ conversationId, message, handoff }) => {
      sent.push({ conversationId, handoff })
      await appendAgentConversationMessages({
        root: props.root,
        id: conversationId,
        messages: [{ role: 'user', text: message, handoff }],
      })
      const toManager =
        handoff.kind === 'report' ||
        handoff.kind === 'failure' ||
        handoff.kind === 'clarification_request'
      const turn = toManager ? props.turns.manager : props.turns.implementation
      const { reply, error } = await turn({
        conversationId,
        message,
        handoff,
        tool: (args) =>
          callTool({
            root: props.root,
            conversationId,
            role: args.role,
            tool: args.tool,
            input: args.input,
          }),
      })
      if (reply || error)
        await appendAgentConversationMessages({
          root: props.root,
          id: conversationId,
          messages: [
            error ? { role: 'error', text: error } : { role: 'agent', text: reply ?? '' },
          ],
        })
      return {}
    },
    stop: async (conversationId) => {
      stopped.push(conversationId)
      busy.delete(conversationId)
    },
  }
  return { port, sent, stopped, busy, runtimeErrors, waiting, answered, workspaceBusy }
}

export async function setupManager(props: { root: string }) {
  const manager = await createAgentConversation({
    root: props.root,
    input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'Coordinate' },
  })
  return { manager }
}

/** Creates an initiative through the Manager's tools and authorizes it as the desktop host would. */
export async function authorizedInitiativeViaTools(props: {
  root: string
  managerId: string
  limits?: Record<string, number>
}) {
  const created = await callTool({
    root: props.root,
    conversationId: props.managerId,
    role: 'manager',
    tool: 'initiative_create',
    input: {
      title: 'Speed up queries',
      objective: 'Make the dashboard fast.',
      scope: {
        scope: 'Optimize dashboard queries.',
        requirements: ['Add indexes'],
        acceptanceCriteria: ['Dashboard loads under one second'],
        ...(props.limits ? { limits: props.limits } : {}),
      },
    },
  })
  if (!created.ok) throw new Error(created.error?.message)
  const initiativeId = created.result.initiative.id as string
  await requestInitiativeAuthorization({
    root: props.root,
    initiativeId,
    expectedScopeVersion: 1,
  })
  await authorizeInitiative({
    root: props.root,
    initiativeId,
    input: { confirmHuman: true, authorizedBy: 'Jordan', expectedScopeVersion: 1 },
    trustedHost: true,
  })
  return { initiativeId }
}

export const completedReport = {
  outcome: 'completed',
  summary: 'Added the index and measured the dashboard.',
  requirementsAddressed: ['Add indexes'],
  acceptanceCriteria: [
    {
      criterion: 'Dashboard loads under one second',
      status: 'met',
      evidence: '0.4s locally',
    },
  ],
  filesChanged: ['src/db/indexes.sql'],
  tests: [{ command: 'npm run test', result: 'passed' }],
}

export const revision = {
  objective: 'Index the events table.',
  instructions: 'Add an index on events(project_id, occurred_at) and measure.',
  acceptanceCriteria: ['Dashboard loads under one second'],
}

export async function createAndDispatch(props: {
  root: string
  managerId: string
  initiativeId: string
  title?: string
}) {
  const created = await callTool({
    root: props.root,
    conversationId: props.managerId,
    role: 'manager',
    tool: 'handoff_create',
    input: {
      initiativeId: props.initiativeId,
      title: props.title ?? 'Index events',
      revision,
    },
  })
  assert.ok(created.ok, created.error?.message ?? '')
  const handoffId = created.result.handoff.id as string
  const dispatched = await callTool({
    root: props.root,
    conversationId: props.managerId,
    role: 'manager',
    tool: 'handoff_dispatch',
    input: { id: handoffId },
  })
  assert.ok(dispatched.ok, dispatched.error?.message ?? '')
  return { handoffId }
}

/** Runs coordinator cycles until nothing changes or the limit is reached. */
export async function settle(props: { kick: () => Promise<void>; cycles?: number }) {
  for (let index = 0; index < (props.cycles ?? 6); index += 1) await props.kick()
}

export const reportingImplementation: ScriptedTurn = async ({ tool }) => {
  const assignment = await tool({
    role: 'implementation',
    tool: 'handoff_get_assignment',
    input: {},
  })
  assert.ok(assignment.ok)
  assert.ok(assignment.result.assignment, 'the implementation sees its assignment')
  const submitted = await tool({
    role: 'implementation',
    tool: 'handoff_submit_report',
    input: { report: completedReport },
  })
  assert.ok(submitted.ok, submitted.error?.message ?? '')
  return { reply: 'Done: index added.' }
}

export const acceptingManager: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind !== 'report') return { reply: 'Noted.' }
  const reviewed = await tool({
    role: 'manager',
    tool: 'handoff_review',
    input: { id: handoff.handoffId, decision: 'accepted' },
  })
  assert.ok(reviewed.ok, reviewed.error?.message ?? '')
  return { reply: 'Accepted the handoff.' }
}
