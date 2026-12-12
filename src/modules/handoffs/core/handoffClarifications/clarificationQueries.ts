import {
  clarificationListQuerySchema,
  type HandoffClarification,
} from '../../../../schemas/handoffClarification.schema'
import { assertOwnedByCaller } from '../handoffConversations/handoffConversations'
import {
  openHandoffStore,
  parseInput,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'
import {
  openStatusSql,
  readClarificationRow,
  toClarification,
} from './clarificationRecords'

/** Read models for clarifications: the Manager's tools, the views, and the coordinator. */

/** A clarification for the Manager that owns it; anyone else gets "not found". */
export async function getClarificationForManager(props: {
  root: string
  callerConversationId: string
  clarificationId: string
}): Promise<{ clarification: HandoffClarification }> {
  const { store } = await openHandoffStore({ root: props.root })
  const clarification = readClarificationRow({
    store,
    clarificationId: props.clarificationId,
  })
  assertOwnedByCaller({
    callerConversationId: props.callerConversationId,
    managerConversationId: clarification.managerConversationId,
  })
  return { clarification }
}

/** One clarification in this project, for the user's own views. */
export async function getClarification(props: {
  root: string
  clarificationId: string
}): Promise<{ clarification: HandoffClarification }> {
  const { store } = await openHandoffStore({ root: props.root })
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: props.clarificationId,
    }),
  }
}

/** The calling Manager's clarifications, open ones by default, newest first. */
export async function listClarificationsForManager(props: {
  root: string
  callerConversationId: string
  query: unknown
}): Promise<{ clarifications: HandoffClarification[] }> {
  const query = parseInput({
    schema: clarificationListQuerySchema,
    value: props.query ?? {},
  })
  const { store } = await openHandoffStore({ root: props.root })
  const rows = store.database
    .prepare(
      `SELECT * FROM handoff_clarifications
       WHERE project_id = ? AND manager_conversation_id = ?
         AND (? IS NULL OR handoff_id = ?)
         AND (CASE WHEN ? IS NULL THEN status IN (${openStatusSql}) ELSE status = ? END)
       ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
    .all(
      store.projectId,
      props.callerConversationId,
      query.handoffId ?? null,
      query.handoffId ?? null,
      query.status ?? null,
      query.status ?? null,
      query.limit,
    ) as Row[]
  return { clarifications: rows.map(toClarification) }
}

/** Every clarification of one handoff, oldest first, for its views. */
export function listHandoffClarifications(props: {
  store: HandoffStore
  handoffId: string
}): { clarifications: HandoffClarification[] } {
  const rows = props.store.database
    .prepare(
      'SELECT * FROM handoff_clarifications WHERE project_id = ? AND handoff_id = ? ORDER BY created_at, id LIMIT 200',
    )
    .all(props.store.projectId, props.handoffId) as Row[]
  return { clarifications: rows.map(toClarification) }
}

/** Open clarifications across the project, oldest first, for the coordinator. */
export function listOpenClarifications(props: { store: HandoffStore }): {
  clarifications: HandoffClarification[]
} {
  const rows = props.store.database
    .prepare(
      `SELECT * FROM handoff_clarifications WHERE project_id = ? AND status IN (${openStatusSql}) ORDER BY created_at, id LIMIT 100`,
    )
    .all(props.store.projectId) as Row[]
  return { clarifications: rows.map(toClarification) }
}

/** Escalated questions waiting for the user in one Manager conversation. */
export async function listManagerDecisions(props: {
  root: string
  managerConversationId: string
}): Promise<{ clarifications: HandoffClarification[] }> {
  const { store } = await openHandoffStore({ root: props.root })
  const rows = store.database
    .prepare(
      "SELECT * FROM handoff_clarifications WHERE project_id = ? AND manager_conversation_id = ? AND status = 'awaiting_user' ORDER BY created_at, id LIMIT 20",
    )
    .all(store.projectId, props.managerConversationId) as Row[]
  return { clarifications: rows.map(toClarification) }
}
