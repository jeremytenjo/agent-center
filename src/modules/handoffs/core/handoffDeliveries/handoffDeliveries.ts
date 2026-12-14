import { z } from 'zod'

import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import {
  handoffDeliveryPurposeSchema,
  handoffRecordIdSchema,
  type HandoffDelivery,
  type HandoffDeliveryPurpose,
} from '../../../../schemas/handoff.schema'
import {
  conflict,
  invalidTransition,
  newId,
  notFound,
  now,
  openHandoffStore,
  parseInput,
  readHandoffRow,
  recordEvent,
  rejected,
  toDelivery,
  toRun,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'

/**
 * Durable records of messages between a Manager and an implementation
 * conversation. Phase 1 stores them and their invariants only: nothing here
 * sends a message, retries, or forwards a report. The idempotency key makes
 * one logical delivery one row, whichever process records it first.
 */

const createDeliverySchema = z
  .object({
    handoffId: handoffRecordIdSchema,
    purpose: handoffDeliveryPurposeSchema,
    idempotencyKey: z.string().trim().min(8).max(200),
    revision: z.number().int().min(1).optional(),
    runId: handoffRecordIdSchema.optional(),
    messageId: z.string().trim().min(1).max(80).optional(),
  })
  .strict()

const deliveryOutcomeSchema = z
  .object({
    status: z.enum(['delivered', 'failed', 'cancelled']),
    failure: z.string().trim().min(1).max(4_000).optional(),
    messageId: z.string().trim().min(1).max(80).optional(),
  })
  .strict()
  .refine((outcome) => outcome.status !== 'failed' || Boolean(outcome.failure), {
    message: 'A failed delivery records why.',
  })

/** Messages the Manager sends; the rest flow back from the implementation. */
const fromManager: HandoffDeliveryPurpose[] = [
  'implementation_instructions',
  'clarification_response',
  'revision_instructions',
  'review_feedback',
]

const needsRevision: HandoffDeliveryPurpose[] = [
  'implementation_instructions',
  'revision_instructions',
]

function readDeliveryRow(props: {
  store: HandoffStore
  deliveryId: string
}): HandoffDelivery {
  const row = props.store.database
    .prepare('SELECT * FROM handoff_deliveries WHERE id = ? AND project_id = ?')
    .get(props.deliveryId, props.store.projectId) as Row | undefined
  if (!row) throw notFound('This delivery does not exist in this project.')
  return toDelivery(row)
}

/**
 * Records one logical delivery. The same idempotency key with the same
 * content returns the existing record; with different content it conflicts.
 * The endpoints come from the handoff: the Manager and the run's destination
 * (or the current destination), in the direction the purpose implies.
 */
export async function recordHandoffDelivery(props: {
  root: string
  input: unknown
}): Promise<{ delivery: HandoffDelivery; created: boolean }> {
  const input = parseInput({ schema: createDeliverySchema, value: props.input })
  const { store } = await openHandoffStore({ root: props.root })
  const id = newId()
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: (): { deliveryId: string; created: boolean } => {
      const handoff = readHandoffRow({ store, handoffId: input.handoffId })
      const run = input.runId
        ? store.database
            .prepare('SELECT * FROM handoff_runs WHERE id = ? AND handoff_id = ?')
            .get(input.runId, handoff.id)
        : undefined
      if (input.runId && !run) throw rejected('The run does not belong to this handoff.')
      if (needsRevision.includes(input.purpose) && input.revision === undefined)
        throw rejected('Instructions are delivered for a specific revision.')
      if (input.revision !== undefined && input.revision > handoff.currentRevision)
        throw rejected('The handoff has no such revision.')
      const destination = run
        ? toRun(run as Row).destinationConversationId
        : handoff.destinationConversationId
      if (!destination)
        throw invalidTransition(
          'The handoff has no destination conversation to deliver to.',
        )
      const manager = handoff.managerConversationId
      const [source, target] = fromManager.includes(input.purpose)
        ? [manager, destination]
        : [destination, manager]
      const existing = store.database
        .prepare(
          'SELECT * FROM handoff_deliveries WHERE project_id = ? AND idempotency_key = ?',
        )
        .get(store.projectId, input.idempotencyKey) as Row | undefined
      if (existing) {
        const delivery = toDelivery(existing)
        const same =
          delivery.handoffId === handoff.id &&
          delivery.purpose === input.purpose &&
          delivery.revision === (input.revision ?? null) &&
          delivery.runId === (input.runId ?? null) &&
          delivery.sourceConversationId === source &&
          delivery.destinationConversationId === target
        if (!same)
          throw conflict('This idempotency key already records a different delivery.')
        return { deliveryId: delivery.id, created: false }
      }
      store.database
        .prepare(
          `INSERT INTO handoff_deliveries (id, project_id, initiative_id, handoff_id, revision, run_id, source_conversation_id, destination_conversation_id, purpose, message_id, status, idempotency_key, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
        )
        .run(
          id,
          store.projectId,
          handoff.initiativeId,
          handoff.id,
          input.revision ?? null,
          input.runId ?? null,
          source,
          target,
          input.purpose,
          input.messageId ?? null,
          input.idempotencyKey,
          at,
          at,
        )
      recordEvent({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        runId: input.runId,
        deliveryId: id,
        type: 'delivery_recorded',
        actor: { kind: 'conversation', conversationId: source },
        occurredAt: at,
        revision: input.revision,
        details: { purpose: input.purpose },
      })
      return { deliveryId: id, created: true }
    },
  })
  return {
    delivery: readDeliveryRow({ store, deliveryId: result.deliveryId }),
    created: result.created,
  }
}

/**
 * Records one delivery attempt's outcome. Failed attempts keep their history
 * and can be followed by another attempt; delivered and cancelled are final.
 */
export async function recordHandoffDeliveryOutcome(props: {
  root: string
  deliveryId: string
  outcome: unknown
}): Promise<{ delivery: HandoffDelivery }> {
  const outcome = parseInput({ schema: deliveryOutcomeSchema, value: props.outcome })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const delivery = readDeliveryRow({ store, deliveryId: props.deliveryId })
      if (delivery.status === 'delivered' || delivery.status === 'cancelled')
        throw invalidTransition(
          `A delivery in the ${delivery.status} state cannot change.`,
        )
      const attempted = outcome.status === 'cancelled' ? 0 : 1
      store.database
        .prepare(
          `UPDATE handoff_deliveries SET status = ?, attempt_count = attempt_count + ?, failure = ?, message_id = COALESCE(?, message_id), updated_at = ?
           WHERE id = ?`,
        )
        .run(
          outcome.status,
          attempted,
          outcome.failure ?? null,
          outcome.messageId ?? null,
          at,
          delivery.id,
        )
      recordEvent({
        store,
        initiativeId: delivery.initiativeId,
        handoffId: delivery.handoffId,
        runId: delivery.runId ?? undefined,
        deliveryId: delivery.id,
        type:
          outcome.status === 'delivered'
            ? 'delivery_succeeded'
            : outcome.status === 'failed'
              ? 'delivery_failed'
              : 'delivery_cancelled',
        actor: { kind: 'system', reason: 'delivery outcome' },
        occurredAt: at,
        details: outcome.failure ? { failure: outcome.failure } : {},
      })
    },
  })
  return { delivery: readDeliveryRow({ store, deliveryId: props.deliveryId }) }
}
