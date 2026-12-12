import type { HandoffReview } from '../../../../schemas/handoffReview.schema'
import { readRunReview } from '../handoffReviews/handoffReviews'
import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import type {
  Handoff,
  HandoffDelivery,
  HandoffDeliveryPurpose,
  HandoffEvent,
  HandoffReport,
  HandoffRevision,
  HandoffRun,
  Initiative,
  InitiativeScopeVersion,
} from '../../../../schemas/handoff.schema'
import { executableInitiativeStatuses } from '../handoffLifecycle/handoffLifecycle'
import { readRunReport } from '../handoffReports/handoffReports'
import {
  handoffSelect,
  now,
  openHandoffStore,
  readActiveAuthorization,
  readHandoffRow,
  readInitiativeRow,
  readScopeVersionRow,
  toDelivery,
  toEvent,
  toHandoff,
  toRevision,
  toRun,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'

/**
 * Read models and markers for the handoff coordinator. The coordinator
 * decides what to do from these durable records only, so a restarted runtime
 * picks up exactly where the previous one stopped.
 */

export const instructionPurposes: HandoffDeliveryPurpose[] = [
  'implementation_instructions',
  'revision_instructions',
]

export const managerBoundPurposes: HandoffDeliveryPurpose[] = [
  'implementation_report',
  'failure_notification',
]

const list = (purposes: HandoffDeliveryPurpose[]) =>
  purposes.map((p) => `'${p}'`).join(', ')

/** Whether the initiative may start or continue autonomous work right now. */
export function initiativeExecutable(props: {
  store: HandoffStore
  initiativeId: string
}): { executable: boolean; initiative: Initiative } {
  const initiative = readInitiativeRow(props)
  const authorization = readActiveAuthorization(props)
  return {
    initiative,
    executable:
      executableInitiativeStatuses.includes(initiative.status) &&
      authorization?.scopeVersion === initiative.currentScopeVersion,
  }
}

export type QueuedHandoff = { handoff: Handoff; newConversation: boolean }

/** Handoffs waiting to be assigned and reserved, oldest first. */
export function listQueuedHandoffs(props: { store: HandoffStore }): {
  handoffs: QueuedHandoff[]
} {
  const rows = props.store.database
    .prepare(
      `${handoffSelect}
       WHERE h.project_id = ? AND h.status = 'queued' AND h.attention_reason IS NULL
         AND NOT EXISTS (SELECT 1 FROM handoff_runs AS r WHERE r.handoff_id = h.id AND r.status IN ('reserved', 'running'))
       ORDER BY h.updated_at, h.id LIMIT 50`,
    )
    .all(props.store.projectId) as Row[]
  return {
    handoffs: rows
      .map(toHandoff)
      .filter(
        (handoff) =>
          initiativeExecutable({ store: props.store, initiativeId: handoff.initiativeId })
            .executable,
      )
      .map((handoff) => {
        const event = props.store.database
          .prepare(
            "SELECT details_json FROM handoff_events WHERE handoff_id = ? AND type = 'dispatch_requested' ORDER BY sequence DESC LIMIT 1",
          )
          .get(handoff.id) as { details_json: string } | undefined
        const details = event
          ? (JSON.parse(event.details_json) as Record<string, unknown>)
          : {}
        return { handoff, newConversation: details.newConversation === true }
      }),
  }
}

export function listRuns(props: {
  store: HandoffStore
  status: 'reserved' | 'running'
}): { runs: HandoffRun[] } {
  return {
    runs: (
      props.store.database
        .prepare(
          'SELECT * FROM handoff_runs WHERE project_id = ? AND status = ? ORDER BY created_at, id',
        )
        .all(props.store.projectId, props.status) as Row[]
    ).map(toRun),
  }
}

/**
 * Runs the coordinator dispatched that finished without their outcome being
 * routed to the Manager yet. Runs recorded outside the coordinator (with no
 * instruction delivery) are not its to route.
 */
export function listUnroutedRuns(props: { store: HandoffStore }): { runs: HandoffRun[] } {
  return {
    runs: (
      props.store.database
        .prepare(
          `SELECT r.* FROM handoff_runs AS r
           WHERE r.project_id = ? AND r.status IN ('completed', 'failed', 'interrupted')
             AND EXISTS (SELECT 1 FROM handoff_deliveries AS i WHERE i.run_id = r.id AND i.purpose IN (${list(instructionPurposes)}))
             AND NOT EXISTS (SELECT 1 FROM handoff_deliveries AS o WHERE o.run_id = r.id AND o.purpose IN (${list(managerBoundPurposes)}))
           ORDER BY r.completed_at, r.id LIMIT 50`,
        )
        .all(props.store.projectId) as Row[]
    ).map(toRun),
  }
}

export function listDeliveries(props: {
  store: HandoffStore
  purposes: HandoffDeliveryPurpose[]
  runId?: string
}): { deliveries: HandoffDelivery[] } {
  return {
    deliveries: (
      props.store.database
        .prepare(
          `SELECT * FROM handoff_deliveries
           WHERE project_id = ? AND status IN ('pending', 'failed') AND purpose IN (${list(props.purposes)})
             AND (? IS NULL OR run_id = ?)
           ORDER BY created_at, id LIMIT 50`,
        )
        .all(props.store.projectId, props.runId ?? null, props.runId ?? null) as Row[]
    ).map(toDelivery),
  }
}

/** The instruction delivery of one run, whatever its status. */
export function readInstructionDelivery(props: { store: HandoffStore; runId: string }): {
  delivery: HandoffDelivery | null
} {
  const row = props.store.database
    .prepare(
      `SELECT * FROM handoff_deliveries WHERE run_id = ? AND purpose IN (${list(instructionPurposes)}) LIMIT 1`,
    )
    .get(props.runId) as Row | undefined
  return { delivery: row ? toDelivery(row) : null }
}

/**
 * Marks that a send is about to start (or, with `submitted: false`, that it
 * provably never reached the conversation). A pending delivery with this mark
 * may already be in the destination thread, so recovery looks there before
 * sending again.
 */
export async function markDeliverySubmission(props: {
  root: string
  deliveryId: string
  submitted: boolean
}): Promise<void> {
  const { store } = await openHandoffStore({ root: props.root })
  runTransaction({
    database: store.database,
    run: () => {
      store.database
        .prepare(
          "UPDATE handoff_deliveries SET submitted_at = ?, updated_at = ? WHERE id = ? AND project_id = ? AND status IN ('pending', 'failed')",
        )
        .run(props.submitted ? now() : null, now(), props.deliveryId, store.projectId)
    },
  })
}

export type HandoffRunContext = {
  run: HandoffRun
  handoff: Handoff
  revision: HandoffRevision
  initiative: Initiative
  scope: InitiativeScopeVersion
  report: HandoffReport | null
  /** The last finished attempt of this handoff before this run, with its report and review. */
  previous: {
    run: HandoffRun
    report: HandoffReport | null
    feedback: string | null
    /** The Manager's structured review of that attempt, when it recorded one. */
    review: HandoffReview | null
  } | null
}

/** Everything needed to brief an implementation agent or report back to its Manager. */
export async function readRunContext(props: {
  root: string
  runId: string
}): Promise<{ context: HandoffRunContext }> {
  const { store } = await openHandoffStore({ root: props.root })
  const run = toRun(
    store.database
      .prepare('SELECT * FROM handoff_runs WHERE id = ? AND project_id = ?')
      .get(props.runId, store.projectId) as Row,
  )
  const previousRow = store.database
    .prepare(
      "SELECT * FROM handoff_runs WHERE handoff_id = ? AND id <> ? AND status IN ('completed', 'failed', 'interrupted') AND created_at <= ? ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .get(run.handoffId, run.id, run.createdAt) as Row | undefined
  const previousRun = previousRow ? toRun(previousRow) : null
  const feedbackRow = previousRun
    ? (store.database
        .prepare(
          "SELECT details_json FROM handoff_events WHERE handoff_id = ? AND type = 'changes_requested' ORDER BY sequence DESC LIMIT 1",
        )
        .get(run.handoffId) as { details_json: string } | undefined)
    : undefined
  return {
    context: {
      run,
      handoff: readHandoffRow({ store, handoffId: run.handoffId }),
      revision: toRevision(
        store.database
          .prepare(
            'SELECT * FROM handoff_revisions WHERE handoff_id = ? AND revision = ?',
          )
          .get(run.handoffId, run.revision) as Row,
      ),
      initiative: readInitiativeRow({ store, initiativeId: run.initiativeId }),
      scope: readScopeVersionRow({
        store,
        initiativeId: run.initiativeId,
        version: run.scopeVersion,
      }),
      report: readRunReport({ store, runId: run.id }).report,
      previous: previousRun
        ? {
            run: previousRun,
            report: readRunReport({ store, runId: previousRun.id }).report,
            review: readRunReview({ store, runId: previousRun.id }).review,
            feedback: feedbackRow
              ? (((JSON.parse(feedbackRow.details_json) as { feedback?: string })
                  .feedback ?? null) as string | null)
              : null,
          }
        : null,
    },
  }
}

/** Manager initiatives with handoff events after `afterSequence`, for the thread's notices. */
export async function listManagerEvents(props: {
  root: string
  managerConversationId: string
  afterSequence: number
  types: string[]
}): Promise<{ events: HandoffEvent[]; lastSequence: number }> {
  const { store } = await openHandoffStore({ root: props.root })
  const rows = store.database
    .prepare(
      `SELECT e.* FROM handoff_events AS e JOIN initiatives AS i ON i.id = e.initiative_id
       WHERE e.project_id = ? AND i.manager_conversation_id = ? AND e.sequence > ?
         AND e.type IN (${props.types.map(() => '?').join(', ')})
       ORDER BY e.sequence LIMIT 50`,
    )
    .all(
      store.projectId,
      props.managerConversationId,
      props.afterSequence,
      ...props.types,
    ) as Row[]
  const events = rows.map(toEvent)
  return { events, lastSequence: events.at(-1)?.sequence ?? props.afterSequence }
}

/** Managers that have initiatives in this project. */
export async function listManagerConversationIds(props: { root: string }): Promise<{
  managerConversationIds: string[]
}> {
  const { store } = await openHandoffStore({ root: props.root })
  return {
    managerConversationIds: (
      store.database
        .prepare(
          'SELECT DISTINCT manager_conversation_id AS id FROM initiatives WHERE project_id = ?',
        )
        .all(store.projectId) as { id: string }[]
    ).map((row) => row.id),
  }
}

/** Whether a conversation was ever a handoff destination in this project. */
export async function hasHandoffAssignment(props: {
  root: string
  conversationId: string
}): Promise<{ assigned: boolean }> {
  const { store } = await openHandoffStore({ root: props.root })
  return {
    assigned: Boolean(
      store.database
        .prepare(
          'SELECT 1 FROM handoff_assignments WHERE project_id = ? AND conversation_id = ? LIMIT 1',
        )
        .get(store.projectId, props.conversationId),
    ),
  }
}

export { openHandoffStore }
