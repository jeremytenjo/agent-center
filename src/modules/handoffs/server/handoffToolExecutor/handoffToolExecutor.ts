import {
  AgentCenterError,
  ERROR_CODES,
  isAgentCenterError,
} from '../../../../core/errors/AgentCenterError'
import type { HandoffCaller } from '../../../../schemas/handoff.schema'
import {
  handoffToolDefinitions,
  type HandoffToolName,
} from '../../../../schemas/handoffTools.schema'
import { assertOwnedByCaller } from '../../core/handoffConversations/handoffConversations'
import {
  closeInitiative,
  requestInitiativeDecision,
} from '../../core/initiativeAuthorization/initiativeAuthorization'
import {
  createHandoff,
  createHandoffRevision,
  getHandoff,
  listHandoffs,
} from '../../core/handoffs/handoffs'
import {
  createInitiative,
  getInitiative,
  listInitiatives,
  requestInitiativeAuthorization,
  reviseInitiativeScope,
} from '../../core/initiatives/initiatives'
import {
  escalateClarification,
  respondToClarification,
} from '../../core/handoffClarifications/answerClarification/answerClarification'
import { requestHandoffClarification } from '../../core/handoffClarifications/requestClarification/requestClarification'
import {
  getCallerAssignment,
  getRunReport,
  submitHandoffReport,
} from '../../core/handoffReports/handoffReports'
import {
  getClarificationForManager,
  listClarificationsForManager,
} from '../../core/handoffClarifications/clarificationQueries'
import { requestHandoffDispatch } from '../../core/handoffDispatch/handoffDispatch'
import { reviewHandoff } from '../../core/handoffReviews/handoffReviews'
import { summarizeRunEvidence } from '../handoffObservability/summarizeRunEvidence'
import { verifyHandoffCredential } from '../handoffCredentials/handoffCredentials'

type Input = Record<string, any>
type Handler = (props: {
  root: string
  caller: HandoffCaller
  input: Input
}) => Promise<unknown>

const ownInitiative = async (props: {
  root: string
  caller: HandoffCaller
  id: string
}) => {
  const details = await getInitiative({ root: props.root, initiativeId: props.id })
  assertOwnedByCaller({
    callerConversationId: props.caller.conversationId,
    managerConversationId: details.initiative.managerConversationId,
  })
  return details
}

const ownHandoff = async (props: { root: string; caller: HandoffCaller; id: string }) => {
  const details = await getHandoff({ root: props.root, handoffId: props.id })
  assertOwnedByCaller({
    callerConversationId: props.caller.conversationId,
    managerConversationId: details.handoff.managerConversationId,
  })
  return details
}

const handlers: Record<HandoffToolName, Handler> = {
  initiative_create: ({ root, caller, input }) =>
    createInitiative({
      root,
      input: { ...input, managerConversationId: caller.conversationId },
    }),
  initiative_get: ({ root, caller, input }) =>
    ownInitiative({ root, caller, id: input.id }),
  initiative_list: ({ root, caller, input }) =>
    listInitiatives({
      root,
      query: { limit: 50, ...input, managerConversationId: caller.conversationId },
    }),
  initiative_revise_scope: async ({ root, caller, input }) => {
    const { id, ...rest } = input
    await ownInitiative({ root, caller, id })
    return reviseInitiativeScope({ root, initiativeId: id, input: rest })
  },
  initiative_request_authorization: async ({ root, caller, input }) => {
    await ownInitiative({ root, caller, id: input.id })
    const result = await requestInitiativeAuthorization({
      root,
      initiativeId: input.id,
      expectedScopeVersion: input.expectedScopeVersion,
    })
    return {
      ...result,
      note: 'The user now sees an authorization card for this scope version in this conversation. Wait for them; you cannot authorize it.',
    }
  },
  initiative_request_decision: async ({ root, caller, input }) => {
    await ownInitiative({ root, caller, id: input.id })
    return requestInitiativeDecision({
      root,
      initiativeId: input.id,
      actorConversationId: caller.conversationId,
      reason: input.reason,
    })
  },
  initiative_complete: async ({ root, caller, input }) => {
    await ownInitiative({ root, caller, id: input.id })
    return closeInitiative({
      root,
      initiativeId: input.id,
      actorConversationId: caller.conversationId,
      outcome: input.outcome,
      reason: input.reason,
    })
  },
  handoff_create: async ({ root, caller, input }) => {
    await ownInitiative({ root, caller, id: input.initiativeId })
    return createHandoff({
      root,
      input: {
        initiativeId: input.initiativeId,
        title: input.title,
        objective: input.revision.objective,
        ...(input.relatedHandoffId ? { relatedHandoffId: input.relatedHandoffId } : {}),
        revision: input.revision,
      },
    })
  },
  handoff_get: async ({ root, caller, input }) => {
    const details = await ownHandoff({ root, caller, id: input.id })
    const reports = await Promise.all(
      details.runs.map(
        async (run) => (await getRunReport({ root, runId: run.id })).report,
      ),
    )
    return { ...details, reports: reports.filter(Boolean) }
  },
  handoff_list: ({ root, caller, input }) =>
    listHandoffs({
      root,
      query: { limit: 50, ...input, managerConversationId: caller.conversationId },
    }),
  handoff_revise: async ({ root, caller, input }) => {
    await ownHandoff({ root, caller, id: input.id })
    return createHandoffRevision({
      root,
      handoffId: input.id,
      input: { ...input.revision, expectedRevision: input.expectedRevision },
    })
  },
  handoff_dispatch: async ({ root, caller, input }) => {
    const result = await requestHandoffDispatch({
      root,
      callerConversationId: caller.conversationId,
      handoffId: input.id,
      ...(input.newConversation ? { newConversation: true } : {}),
    })
    return {
      ...result,
      note: 'Queued. Agent Center assigns the implementation conversation and returns the report to this conversation when the work finishes. End your turn; do not poll.',
    }
  },
  handoff_review: async ({ root, caller, input }) => {
    const { id, decision, feedback, ...assessment } = input
    await ownHandoff({ root, caller, id })
    return reviewHandoff({
      root,
      handoffId: id,
      actorConversationId: caller.conversationId,
      decision,
      ...(feedback ? { feedback } : {}),
      assessment,
    })
  },
  handoff_get_evidence: async ({ root, caller, input }) => {
    const details = await ownHandoff({ root, caller, id: input.id })
    const runId = input.runId ?? details.runs.at(-1)?.id
    if (!runId) return { evidence: null, note: 'This handoff has no attempts yet.' }
    if (!details.runs.some((run) => run.id === runId))
      throw new AgentCenterError({
        code: ERROR_CODES.selectionNotFound,
        message: 'This attempt does not belong to this handoff.',
      })
    const { evidence } = await summarizeRunEvidence({ root, handoffId: input.id, runId })
    return { evidence }
  },
  handoff_clarification_list: ({ root, caller, input }) =>
    listClarificationsForManager({
      root,
      callerConversationId: caller.conversationId,
      query: input,
    }),
  handoff_clarification_get: ({ root, caller, input }) =>
    getClarificationForManager({
      root,
      callerConversationId: caller.conversationId,
      clarificationId: input.clarificationId,
    }),
  handoff_clarification_respond: async ({ root, caller, input }) => {
    const { clarificationId, ...response } = input
    const result = await respondToClarification({
      root,
      callerConversationId: caller.conversationId,
      clarificationId,
      input: response,
    })
    return {
      ...result,
      note: 'Recorded. Agent Center delivers it to the implementation run after this turn ends.',
    }
  },
  handoff_clarification_escalate: async ({ root, caller, input }) => {
    const { clarificationId, ...escalation } = input
    const result = await escalateClarification({
      root,
      callerConversationId: caller.conversationId,
      clarificationId,
      input: escalation,
    })
    return {
      ...result,
      note: 'The user sees a decision card in this conversation. Their decision comes back to you as a message; end your turn now.',
    }
  },
  handoff_request_clarification: async ({ root, caller, input }) => {
    const result = await requestHandoffClarification({
      root,
      callerConversationId: caller.conversationId,
      input,
    })
    return {
      clarificationId: result.clarification.id,
      duplicate: !result.created,
      note: 'Your Manager has the question. End your turn now; the answer arrives as your next message and you continue the same run.',
    }
  },
  handoff_get_assignment: async ({ root, caller }) => {
    const { assignment } = await getCallerAssignment({
      root,
      callerConversationId: caller.conversationId,
    })
    return assignment
      ? { assignment }
      : { assignment: null, note: 'This conversation has no handoff in progress.' }
  },
  handoff_submit_report: async ({ root, caller, input }) => {
    const result = await submitHandoffReport({
      root,
      callerConversationId: caller.conversationId,
      ...(input.runId ? { runId: input.runId } : {}),
      input: input.report,
    })
    return {
      reportId: result.report.id,
      runId: result.report.runId,
      duplicate: result.duplicate,
      note: 'Recorded. Agent Center returns it to the Manager when this turn ends.',
    }
  },
}

export type HandoffToolResponse =
  | { ok: true; result: unknown }
  | { ok: false; error: { code: string; message: string } }

const failure = (code: string, message: string): HandoffToolResponse => ({
  ok: false,
  error: { code, message },
})

/**
 * Runs one agent-facing tool call. The caller comes only from the presented
 * credential; the tool must belong to the caller's role, its input must match
 * the tool's schema, and the core operation enforces ownership, authorization,
 * scope, assignment, and limits. Responses never include the credential.
 */
export async function executeHandoffTool(props: {
  root: string
  credential: string
  tool: string
  input: unknown
  onChange?: () => void
}): Promise<{ response: HandoffToolResponse }> {
  const { caller } = verifyHandoffCredential({
    root: props.root,
    token: props.credential,
  })
  if (!caller)
    return {
      response: failure(
        ERROR_CODES.repositoryBoundary,
        'This handoff tool session is not valid anymore. Agent Center restarts the tools with the next turn.',
      ),
    }
  const definition = handoffToolDefinitions.find((tool) => tool.name === props.tool)
  if (!definition)
    return {
      response: failure(
        ERROR_CODES.invalidArguments,
        `Unknown handoff tool ${props.tool}.`,
      ),
    }
  if (definition.role !== caller.role)
    return {
      response: failure(
        ERROR_CODES.repositoryBoundary,
        caller.role === 'implementation'
          ? 'Implementation conversations cannot create, dispatch, or review handoffs.'
          : 'Only an implementation conversation can use this tool.',
      ),
    }
  const parsed = definition.input.safeParse(props.input ?? {})
  if (!parsed.success)
    return {
      response: failure(
        ERROR_CODES.invalidArguments,
        parsed.error.issues
          .slice(0, 4)
          .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
          .join('; '),
      ),
    }
  try {
    const result = await handlers[definition.name]({
      root: props.root,
      caller,
      input: parsed.data as Input,
    })
    props.onChange?.()
    return { response: { ok: true, result } }
  } catch (error) {
    if (isAgentCenterError(error)) return { response: failure(error.code, error.message) }
    const message = error instanceof Error ? error.message : String(error)
    return {
      response: failure(
        ERROR_CODES.internal,
        new AgentCenterError({ code: ERROR_CODES.internal, message }).message,
      ),
    }
  }
}
