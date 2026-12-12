import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import type { HandoffActor, InitiativeStatus } from '../../../../schemas/handoff.schema'
import {
  clarificationDecisionInputSchema,
  clarificationEscalationInputSchema,
  clarificationRequestInputSchema,
  clarificationResponseInputSchema,
  type ClarificationOption,
  type HandoffClarification,
} from '../../../../schemas/handoffClarification.schema'
import { assertOwnedByCaller } from '../handoffConversations/handoffConversations'
import { assertHandoffTransition } from '../handoffLifecycle/handoffLifecycle'
import {
  conflict,
  invalidTransition,
  newId,
  now,
  openHandoffStore,
  parseInput,
  readActiveAuthorization,
  readHandoffRow,
  readInitiativeRow,
  recordEvent,
  rejected,
  toRun,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'
import {
  readClarificationRow,
  readOpenClarification,
  type StoredQuestion,
} from './clarificationRecords'

/**
 * Manager-mediated clarification: the named operations that move a
 * clarification through its lifecycle. Identities come from the caller's
 * runtime credential (implementation or Manager conversation) or from the
 * trusted desktop host (the user's decision); none are accepted from input.
 * Every change is a conditional update inside one transaction, so a second,
 * late, or concurrent answer finds the clarification already moved and fails.
 */

/** Questions one run may route to its Manager; later questions go to the run's report. */
export const MAX_CLARIFICATIONS_PER_RUN = 5
/** Escalations one run may raise to the user before Agent Center stops autonomous handling. */
export const MAX_ESCALATIONS_PER_RUN = 2

/** Initiative states in which a recorded question or answer may still lead to work. */
const continuingStatuses: InitiativeStatus[] = [
  'authorized',
  'active',
  'paused',
  'awaiting_decision',
]

const normalize = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Whether the initiative's current authorization still covers questions and
 * answers. A paused initiative keeps them (delivery waits for resume); a
 * revoked, re-scoped, or closed one does not.
 */
function authorizedForClarification(props: {
  store: HandoffStore
  initiativeId: string
}): {
  authorized: boolean
  reason: string | null
  scopeVersion: number
} {
  const initiative = readInitiativeRow(props)
  const authorization = readActiveAuthorization(props)
  const authorized =
    continuingStatuses.includes(initiative.status) &&
    authorization?.scopeVersion === initiative.currentScopeVersion
  return {
    authorized,
    scopeVersion: initiative.currentScopeVersion,
    reason: authorized
      ? null
      : initiative.status === 'awaiting_authorization'
        ? 'The initiative is waiting for the user to authorize a new scope.'
        : `The initiative is ${initiative.status.replaceAll('_', ' ')} and its authorization does not cover new work.`,
  }
}

const instructionsSent = (props: { store: HandoffStore; runId: string }): boolean =>
  Boolean(
    props.store.database
      .prepare(
        "SELECT 1 FROM handoff_deliveries WHERE run_id = ? AND purpose IN ('implementation_instructions', 'revision_instructions') AND (submitted_at IS NOT NULL OR status = 'delivered') LIMIT 1",
      )
      .get(props.runId),
  )

const answerHandedOver = (props: {
  store: HandoffStore
  clarificationId: string
}): boolean =>
  Boolean(
    props.store.database
      .prepare(
        "SELECT 1 FROM handoff_deliveries WHERE idempotency_key = ? AND project_id = ? AND (submitted_at IS NOT NULL OR status = 'delivered')",
      )
      .get(`clarification:${props.clarificationId}:response`, props.store.projectId),
  )

function readRunningRunOf(props: { store: HandoffStore; conversationId: string }) {
  const row = props.store.database
    .prepare(
      "SELECT * FROM handoff_runs WHERE project_id = ? AND destination_conversation_id = ? AND status IN ('reserved', 'running') ORDER BY created_at DESC LIMIT 1",
    )
    .get(props.store.projectId, props.conversationId) as Row | undefined
  return row ? toRun(row) : null
}

type Limited = { limited: string }

/**
 * Inserts a clarification for a running run, or returns why it cannot be
 * routed. Shared by the agent tool and by runtime questions.
 */
function insertClarification(props: {
  store: HandoffStore
  runId: string
  source: HandoffClarification['source']
  stored: StoredQuestion
  runtimeQuestionId?: string
  at: string
}): { clarificationId: string; created: boolean } | Limited {
  const { store, at } = props
  const run = toRun(
    store.database
      .prepare('SELECT * FROM handoff_runs WHERE id = ?')
      .get(props.runId) as Row,
  )
  // As with reports: a reserved run whose instructions were sent is already executing.
  if (
    !(
      run.status === 'running' ||
      (run.status === 'reserved' && instructionsSent({ store, runId: run.id }))
    )
  )
    throw invalidTransition('Questions can only be asked while the run is running.')
  const handoff = readHandoffRow({ store, handoffId: run.handoffId })
  if (props.runtimeQuestionId) {
    const existing = store.database
      .prepare(
        'SELECT id FROM handoff_clarifications WHERE run_id = ? AND runtime_question_id = ?',
      )
      .get(run.id, props.runtimeQuestionId) as { id: string } | undefined
    if (existing) return { clarificationId: existing.id, created: false }
  }
  let { clarification: open } = readOpenClarification({ store, runId: run.id })
  // An answer already handed to the runtime: the agent asking again has it.
  if (
    open?.status === 'answered' &&
    answerHandedOver({ store, clarificationId: open.id })
  ) {
    store.database
      .prepare(
        "UPDATE handoff_clarifications SET status = 'resolved', updated_at = ?, resolved_at = ? WHERE id = ? AND status = 'answered'",
      )
      .run(at, at, open.id)
    recordEvent({
      store,
      initiativeId: open.initiativeId,
      handoffId: open.handoffId,
      runId: open.runId,
      type: 'clarification_resolved',
      actor: { kind: 'system', reason: 'handoff coordinator' },
      occurredAt: at,
      revision: open.revision,
      details: { clarificationId: open.id },
    })
    open = null
  }
  if (open) {
    if (
      open.source === props.source &&
      normalize(open.question) === normalize(props.stored.question)
    )
      return { clarificationId: open.id, created: false }
    throw conflict(
      'This run already has an open question for its Manager. Wait for that answer before asking another.',
    )
  }
  const authorization = authorizedForClarification({
    store,
    initiativeId: run.initiativeId,
  })
  if (!authorization.authorized) return { limited: authorization.reason ?? '' }
  const asked = store.database
    .prepare(
      'SELECT question_json, response_json FROM handoff_clarifications WHERE run_id = ?',
    )
    .all(run.id) as { question_json: string; response_json: string | null }[]
  const repeat = asked.find(
    (row) =>
      normalize((JSON.parse(row.question_json) as StoredQuestion).question) ===
      normalize(props.stored.question),
  )
  if (repeat?.response_json)
    return {
      limited: `You already asked this in this run. The Manager answered: ${(JSON.parse(repeat.response_json) as { answer: string }).answer}`,
    }
  if (asked.length >= MAX_CLARIFICATIONS_PER_RUN) {
    const reason = `This run reached its limit of ${MAX_CLARIFICATIONS_PER_RUN} questions for its Manager.`
    store.database
      .prepare('UPDATE handoffs SET attention_reason = ?, updated_at = ? WHERE id = ?')
      .run(reason, at, handoff.id)
    recordEvent({
      store,
      initiativeId: run.initiativeId,
      handoffId: handoff.id,
      runId: run.id,
      type: 'execution_limit_reached',
      actor: { kind: 'system', reason: 'clarification limit' },
      occurredAt: at,
      revision: run.revision,
      details: { limit: 'clarifications per run', value: MAX_CLARIFICATIONS_PER_RUN },
    })
    return { limited: reason }
  }
  const id = newId()
  store.database
    .prepare(
      `INSERT INTO handoff_clarifications (id, project_id, initiative_id, handoff_id, run_id, revision, scope_version, implementation_conversation_id, manager_conversation_id, source, runtime_question_id, question_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_manager', ?, ?)`,
    )
    .run(
      id,
      store.projectId,
      run.initiativeId,
      handoff.id,
      run.id,
      run.revision,
      authorization.scopeVersion,
      run.destinationConversationId,
      handoff.managerConversationId,
      props.source,
      props.runtimeQuestionId ?? null,
      JSON.stringify(props.stored),
      at,
      at,
    )
  if (handoff.status === 'implementing') {
    assertHandoffTransition({ from: 'implementing', to: 'clarification_required' })
    store.database
      .prepare('UPDATE handoffs SET status = ?, updated_at = ? WHERE id = ?')
      .run('clarification_required', at, handoff.id)
  }
  recordEvent({
    store,
    initiativeId: run.initiativeId,
    handoffId: handoff.id,
    runId: run.id,
    type: 'clarification_requested',
    actor: { kind: 'conversation', conversationId: run.destinationConversationId },
    occurredAt: at,
    revision: run.revision,
    details: { clarificationId: id, source: props.source, routedTo: 'manager' },
  })
  return { clarificationId: id, created: true }
}

/**
 * An implementation agent asks its Manager a routine question through its
 * handoff tool. The run is the caller's own running run; the Manager is the
 * one that owns the handoff. The agent ends its turn and the run stays open:
 * the answer comes back as a continuation of the same run, never as a new
 * attempt.
 */
export async function requestHandoffClarification(props: {
  root: string
  callerConversationId: string
  input: unknown
}): Promise<{ clarification: HandoffClarification; created: boolean }> {
  const input = parseInput({
    schema: clarificationRequestInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: () => {
      const run = readRunningRunOf({ store, conversationId: props.callerConversationId })
      if (!run) throw rejected('This conversation has no running handoff to ask about.')
      return insertClarification({
        store,
        runId: run.id,
        source: 'agent_tool',
        stored: {
          question: input.question,
          options: input.options,
          context: input.context ?? null,
        },
        at,
      })
    },
  })
  if ('limited' in result)
    throw rejected(
      `${result.limited} Do not wait for an answer: continue within the instructions if you safely can, or submit your report with the question as a blocker.`,
    )
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: result.clarificationId,
    }),
    created: result.created,
  }
}

/**
 * A provider question tool is waiting inside a live implementation turn. A
 * single question with plain choices is routed to the Manager; anything else
 * (several questions at once, a limit, a lapsed authorization) stays with the
 * user in the implementation conversation, as before.
 */
export async function routeRuntimeQuestion(props: {
  root: string
  runId: string
  question: { id: string; questions: unknown[] }
}): Promise<{ clarification: HandoffClarification | null; reason: string | null }> {
  const parsed = parseRuntimeQuestion({ questions: props.question.questions })
  if (!parsed)
    return {
      clarification: null,
      reason: 'The question has several parts or a shape the Manager cannot answer.',
    }
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: () =>
      insertClarification({
        store,
        runId: props.runId,
        source: 'runtime_question',
        stored: parsed,
        runtimeQuestionId: props.question.id,
        at,
      }),
  })
  if ('limited' in result) return { clarification: null, reason: result.limited }
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: result.clarificationId,
    }),
    reason: null,
  }
}

/** One asked item with a question and plain labelled options, or null. */
export function parseRuntimeQuestion(props: {
  questions: unknown[]
}): StoredQuestion | null {
  if (props.questions.length !== 1) return null
  const item = props.questions[0] as Record<string, unknown> | null
  if (!item || typeof item.question !== 'string' || !item.question.trim()) return null
  if (item.multiSelect === true) return null
  const options = Array.isArray(item.options) ? item.options : []
  const parsed: ClarificationOption[] = []
  for (const option of options.slice(0, 8)) {
    const value = option as Record<string, unknown> | null
    if (!value || typeof value.label !== 'string' || !value.label.trim()) return null
    parsed.push({
      label: value.label.trim().slice(0, 200),
      ...(typeof value.description === 'string' && value.description.trim()
        ? { description: value.description.trim().slice(0, 1_000) }
        : {}),
    })
  }
  return {
    question: item.question.trim().slice(0, 4_000),
    options: parsed,
    context: typeof item.header === 'string' ? item.header.slice(0, 200) : null,
    ...(typeof item.id === 'string' ? { runtimeItemId: item.id } : {}),
  }
}

/** Reads a clarification for its owning Manager, verifying ownership. */
function readOwned(props: {
  store: HandoffStore
  clarificationId: string
  callerConversationId: string
}): HandoffClarification {
  const clarification = readClarificationRow(props)
  assertOwnedByCaller({
    callerConversationId: props.callerConversationId,
    managerConversationId: clarification.managerConversationId,
  })
  return clarification
}

function assertRunStillWaiting(props: {
  store: HandoffStore
  clarification: HandoffClarification
}): void {
  const run = props.store.database
    .prepare('SELECT status FROM handoff_runs WHERE id = ?')
    .get(props.clarification.runId) as { status: string }
  if (run.status !== 'running')
    throw invalidTransition(
      `The run that asked this question has ended (${run.status}); the question no longer waits for an answer.`,
    )
  const handoff = readHandoffRow({
    store: props.store,
    handoffId: props.clarification.handoffId,
  })
  if (handoff.status === 'cancelled')
    throw invalidTransition(
      'The handoff was cancelled; the question no longer waits for an answer.',
    )
}

function updateOpen(props: {
  store: HandoffStore
  clarification: HandoffClarification
  from: HandoffClarification['status']
  set: string
  values: (string | null)[]
}): void {
  const result = props.store.database
    .prepare(
      `UPDATE handoff_clarifications SET ${props.set} WHERE id = ? AND status = '${props.from}'`,
    )
    .run(...props.values, props.clarification.id)
  if (Number(result.changes) !== 1)
    throw conflict('This clarification was already answered or changed. Read it again.')
}

/**
 * The Manager answers a question that waits for it. The answer is recorded
 * here and delivered by the coordinator; a paused initiative keeps it until it
 * resumes. A question escalated to the user cannot be answered until the user
 * decides.
 */
export async function respondToClarification(props: {
  root: string
  callerConversationId: string
  clarificationId: string
  input: unknown
}): Promise<{ clarification: HandoffClarification }> {
  const input = parseInput({
    schema: clarificationResponseInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const clarification = readOwned({ store, ...props })
      if (clarification.status === 'awaiting_user')
        throw invalidTransition(
          'This question was escalated to the user. Wait for their decision; it reaches you as a message.',
        )
      if (clarification.status !== 'awaiting_manager')
        throw invalidTransition(
          `This clarification is ${clarification.status.replaceAll('_', ' ')} and takes no answer.`,
        )
      assertRunStillWaiting({ store, clarification })
      const authorization = authorizedForClarification({
        store,
        initiativeId: clarification.initiativeId,
      })
      if (!authorization.authorized)
        throw invalidTransition(
          authorization.reason ?? 'The initiative is not authorized.',
        )
      if (
        input.choice &&
        clarification.options.length &&
        !clarification.options.some((option) => option.label === input.choice)
      )
        throw rejected('The choice must be one of the question’s options.')
      const response = {
        answer: input.answer,
        choice: input.choice ?? null,
        respondedBy: { kind: 'manager', conversationId: props.callerConversationId },
        respondedAt: at,
        scopeVersion: authorization.scopeVersion,
      }
      updateOpen({
        store,
        clarification,
        from: 'awaiting_manager',
        set: "status = 'answered', response_json = ?, updated_at = ?",
        values: [JSON.stringify(response), at],
      })
      recordEvent({
        store,
        initiativeId: clarification.initiativeId,
        handoffId: clarification.handoffId,
        runId: clarification.runId,
        type: 'clarification_answered',
        actor: { kind: 'conversation', conversationId: props.callerConversationId },
        occurredAt: at,
        revision: clarification.revision,
        scopeVersion: authorization.scopeVersion,
        details: { clarificationId: clarification.id },
      })
    },
  })
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: props.clarificationId,
    }),
  }
}

/**
 * The Manager hands a consequential question to the user. It stays open; the
 * user's decision comes back to the Manager, which then answers. Escalating
 * never authorizes anything and never changes the scope.
 */
export async function escalateClarification(props: {
  root: string
  callerConversationId: string
  clarificationId: string
  input: unknown
}): Promise<{ clarification: HandoffClarification }> {
  const input = parseInput({
    schema: clarificationEscalationInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const clarification = readOwned({ store, ...props })
      if (clarification.status !== 'awaiting_manager' || clarification.decision)
        throw invalidTransition(
          clarification.decision
            ? 'The user already decided this question. Answer it now with handoff_clarification_respond.'
            : `This clarification is ${clarification.status.replaceAll('_', ' ')} and cannot be escalated.`,
        )
      assertRunStillWaiting({ store, clarification })
      const escalations = store.database
        .prepare(
          'SELECT COUNT(*) AS count FROM handoff_clarifications WHERE run_id = ? AND escalation_json IS NOT NULL',
        )
        .get(clarification.runId) as { count: number }
      if (Number(escalations.count) >= MAX_ESCALATIONS_PER_RUN)
        throw invalidTransition(
          `This run already escalated ${MAX_ESCALATIONS_PER_RUN} questions to the user. Answer within the authorized scope, or ask the user directly in your conversation.`,
        )
      updateOpen({
        store,
        clarification,
        from: 'awaiting_manager',
        set: "status = 'awaiting_user', escalation_json = ?, updated_at = ?",
        values: [JSON.stringify({ ...input, escalatedAt: at }), at],
      })
      recordEvent({
        store,
        initiativeId: clarification.initiativeId,
        handoffId: clarification.handoffId,
        runId: clarification.runId,
        type: 'clarification_escalated',
        actor: { kind: 'conversation', conversationId: props.callerConversationId },
        occurredAt: at,
        revision: clarification.revision,
        details: {
          clarificationId: clarification.id,
          reason: input.reason,
          scopeExpansion: input.scopeExpansion,
        },
      })
    },
  })
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: props.clarificationId,
    }),
  }
}

/**
 * The user decides an escalated question, through the trusted desktop host.
 * The decision goes back to the Manager as a message; it never answers the
 * implementation agent directly and never authorizes a new scope.
 */
export async function decideClarification(props: {
  root: string
  clarificationId: string
  input: unknown
  trustedHost: boolean
}): Promise<{ clarification: HandoffClarification }> {
  if (!props.trustedHost)
    throw rejected('Only the user, through the Agent Center desktop app, decides this.')
  const input = parseInput({
    schema: clarificationDecisionInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const clarification = readClarificationRow({ store, ...props })
      if (clarification.status !== 'awaiting_user')
        throw invalidTransition(
          clarification.decision
            ? 'This decision was already recorded.'
            : `This question is ${clarification.status.replaceAll('_', ' ')} and no longer waits for a decision.`,
        )
      assertRunStillWaiting({ store, clarification })
      if (
        input.choice &&
        clarification.escalation?.alternatives.length &&
        !clarification.escalation.alternatives.includes(input.choice)
      )
        throw rejected('The choice must be one of the alternatives the Manager offered.')
      const decidedBy = { name: input.decidedBy, trusted: true }
      updateOpen({
        store,
        clarification,
        from: 'awaiting_user',
        set: "status = 'awaiting_manager', decision_json = ?, updated_at = ?",
        values: [
          JSON.stringify({
            choice: input.choice ?? null,
            note: input.note ?? null,
            decidedBy,
            decidedAt: at,
          }),
          at,
        ],
      })
      const actor: HandoffActor = { kind: 'human', ...decidedBy }
      recordEvent({
        store,
        initiativeId: clarification.initiativeId,
        handoffId: clarification.handoffId,
        runId: clarification.runId,
        type: 'clarification_decided',
        actor,
        occurredAt: at,
        revision: clarification.revision,
        details: { clarificationId: clarification.id },
      })
    },
  })
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: props.clarificationId,
    }),
  }
}

/**
 * Settles an open clarification once the coordinator knows how it ended:
 * - resolved: the Manager's answer reached the implementation runtime;
 * - expired: the runtime question stopped waiting first (the user answered it
 *   in the implementation conversation, it timed out, or the turn moved on);
 * - failed: the answer could not be delivered, which needs the user.
 * A resolved or expired question returns its handoff to implementing.
 */
export async function settleClarification(props: {
  root: string
  clarificationId: string
  outcome: 'resolved' | 'expired' | 'failed'
  note?: string
}): Promise<{ clarification: HandoffClarification; changed: boolean }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: (): { changed: boolean } => {
      const clarification = readClarificationRow({ store, ...props })
      if (
        props.outcome === 'resolved'
          ? clarification.status !== 'answered'
          : !['awaiting_manager', 'awaiting_user', 'answered'].includes(
              clarification.status,
            )
      )
        return { changed: false }
      store.database
        .prepare(
          'UPDATE handoff_clarifications SET status = ?, outcome_note = ?, updated_at = ?, resolved_at = ? WHERE id = ? AND status = ?',
        )
        .run(
          props.outcome,
          props.note ?? null,
          at,
          at,
          clarification.id,
          clarification.status,
        )
      const handoff = readHandoffRow({ store, handoffId: clarification.handoffId })
      if (props.outcome === 'failed') {
        const reason = `A clarification could not be delivered: ${props.note ?? 'unknown reason'}`
        store.database
          .prepare(
            'UPDATE handoffs SET attention_reason = ?, updated_at = ? WHERE id = ?',
          )
          .run(reason.slice(0, 1_000), at, handoff.id)
      } else if (handoff.status === 'clarification_required') {
        store.database
          .prepare(
            "UPDATE handoffs SET status = 'implementing', updated_at = ? WHERE id = ?",
          )
          .run(at, handoff.id)
      }
      recordEvent({
        store,
        initiativeId: clarification.initiativeId,
        handoffId: clarification.handoffId,
        runId: clarification.runId,
        type:
          props.outcome === 'resolved'
            ? 'clarification_resolved'
            : props.outcome === 'expired'
              ? 'clarification_expired'
              : 'clarification_failed',
        actor: { kind: 'system', reason: 'handoff coordinator' },
        occurredAt: at,
        revision: clarification.revision,
        details: {
          clarificationId: clarification.id,
          ...(props.note ? { note: props.note } : {}),
        },
      })
      return { changed: true }
    },
  })
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: props.clarificationId,
    }),
    changed: result.changed,
  }
}
