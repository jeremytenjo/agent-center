import {
  openClarificationStatuses,
  type ClarificationOption,
  type ClarificationStatus,
  type HandoffClarification,
} from '../../../../schemas/handoffClarification.schema'
import { notFound, recordEvent, type HandoffStore, type Row } from '../utils/handoffStore'

/**
 * Row mapping and in-transaction helpers for clarifications. The operations
 * that change a clarification live in `handoffClarifications`; these helpers
 * are shared with run settlement so a run that ends settles its question in
 * the same transaction.
 */

export type StoredQuestion = {
  question: string
  options: ClarificationOption[]
  context: string | null
  /** The provider's id for the one asked item, for runtime questions. */
  runtimeItemId?: string
}

const sqlList = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(', ')

export const openStatusSql = sqlList(openClarificationStatuses)

const parse = <T>(value: unknown): T | null =>
  value === null || value === undefined ? null : (JSON.parse(String(value)) as T)

export function toClarification(row: Row): HandoffClarification {
  const question = parse<StoredQuestion>(row.question_json) as StoredQuestion
  return {
    id: String(row.id),
    initiativeId: String(row.initiative_id),
    handoffId: String(row.handoff_id),
    runId: String(row.run_id),
    revision: Number(row.revision),
    scopeVersion: Number(row.scope_version),
    implementationConversationId: String(row.implementation_conversation_id),
    managerConversationId: String(row.manager_conversation_id),
    source: String(row.source) as HandoffClarification['source'],
    runtimeQuestionId: row.runtime_question_id ? String(row.runtime_question_id) : null,
    question: question.question,
    options: question.options,
    context: question.context,
    status: String(row.status) as ClarificationStatus,
    escalation: parse(row.escalation_json),
    decision: parse(row.decision_json),
    response: parse(row.response_json),
    outcomeNote: row.outcome_note ? String(row.outcome_note) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
  }
}

export function readStoredQuestion(props: {
  store: HandoffStore
  clarificationId: string
}): { stored: StoredQuestion } {
  const row = props.store.database
    .prepare('SELECT question_json FROM handoff_clarifications WHERE id = ?')
    .get(props.clarificationId) as { question_json: string }
  return { stored: JSON.parse(row.question_json) as StoredQuestion }
}

export function readClarificationRow(props: {
  store: HandoffStore
  clarificationId: string
}): HandoffClarification {
  const row = props.store.database
    .prepare('SELECT * FROM handoff_clarifications WHERE id = ? AND project_id = ?')
    .get(props.clarificationId, props.store.projectId) as Row | undefined
  if (!row) throw notFound('No clarification with this id exists in this project.')
  return toClarification(row)
}

/** The run's one open clarification, if it has one. */
export function readOpenClarification(props: { store: HandoffStore; runId: string }): {
  clarification: HandoffClarification | null
} {
  const row = props.store.database
    .prepare(
      `SELECT * FROM handoff_clarifications WHERE run_id = ? AND project_id = ? AND status IN (${openStatusSql})`,
    )
    .get(props.runId, props.store.projectId) as Row | undefined
  return { clarification: row ? toClarification(row) : null }
}

/** The open clarification of each handoff, keyed by handoff id. */
export function readOpenClarificationStatuses(props: {
  store: HandoffStore
  handoffIds: string[]
}): { statuses: Map<string, ClarificationStatus> } {
  const statuses = new Map<string, ClarificationStatus>()
  if (!props.handoffIds.length) return { statuses }
  const rows = props.store.database
    .prepare(
      `SELECT handoff_id, status FROM handoff_clarifications
       WHERE project_id = ? AND status IN (${openStatusSql}) AND handoff_id IN (${props.handoffIds.map(() => '?').join(', ')})`,
    )
    .all(props.store.projectId, ...props.handoffIds) as {
    handoff_id: string
    status: ClarificationStatus
  }[]
  rows.forEach((row) => statuses.set(row.handoff_id, row.status))
  return { statuses }
}

/**
 * Settles every open clarification of a run that is ending, inside the
 * caller's transaction, and cancels its clarification deliveries that were
 * not sent. History stays; nothing is deleted.
 */
export function cancelRunClarifications(props: {
  store: HandoffStore
  runId: string
  reason: string
  at: string
}): { cancelled: number } {
  const { store } = props
  const open = store.database
    .prepare(
      `SELECT * FROM handoff_clarifications WHERE run_id = ? AND status IN (${openStatusSql})`,
    )
    .all(props.runId) as Row[]
  open.map(toClarification).forEach((clarification) => {
    store.database
      .prepare(
        "UPDATE handoff_clarifications SET status = 'cancelled', outcome_note = ?, updated_at = ?, resolved_at = ? WHERE id = ?",
      )
      .run(props.reason, props.at, props.at, clarification.id)
    recordEvent({
      store,
      initiativeId: clarification.initiativeId,
      handoffId: clarification.handoffId,
      runId: clarification.runId,
      type: 'clarification_cancelled',
      actor: { kind: 'system', reason: props.reason },
      occurredAt: props.at,
      revision: clarification.revision,
      details: { clarificationId: clarification.id, reason: props.reason },
    })
  })
  store.database
    .prepare(
      "UPDATE handoff_deliveries SET status = 'cancelled', failure = ?, updated_at = ? WHERE run_id = ? AND status IN ('pending', 'failed') AND purpose IN ('clarification_request', 'clarification_response')",
    )
    .run(props.reason, props.at, props.runId)
  return { cancelled: open.length }
}
