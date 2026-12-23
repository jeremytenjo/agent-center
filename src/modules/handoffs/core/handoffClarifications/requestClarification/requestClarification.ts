import {
  type HandoffStore,
  toRun,
  type Row,
  invalidTransition,
  readHandoffRow,
  recordEvent,
  conflict,
  newId,
  parseInput,
  openHandoffStore,
  now,
  rejected,
} from '../../utils/handoffStore'
import {
  type HandoffClarification,
  clarificationRequestInputSchema,
  type ClarificationOption,
} from '../../../../../schemas/handoffClarification.schema'
import {
  type StoredQuestion,
  readOpenClarification,
  readClarificationRow,
} from '../clarificationRecords'
import {
  type Limited,
  instructionsSent,
  answerHandedOver,
  normalize,
  authorizedForClarification,
  MAX_CLARIFICATIONS_PER_RUN,
  readRunningRunOf,
} from '../clarificationGuards/clarificationGuards'
import { assertHandoffTransition } from '../../handoffLifecycle/handoffLifecycle'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'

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
