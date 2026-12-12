import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import type { HandoffActor } from '../../../../schemas/handoff.schema'
import {
  handoffReviewInputSchema,
  type HandoffReview,
} from '../../../../schemas/handoffReview.schema'
import { requireManagerConversation } from '../handoffConversations/handoffConversations'
import { assertHandoffTransition } from '../handoffLifecycle/handoffLifecycle'
import {
  newId,
  now,
  openHandoffStore,
  parseInput,
  readHandoffRow,
  recordEvent,
  rejected,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'

/**
 * The Manager's review of a submitted implementation, kept as a structured,
 * append-only record per attempt: the decision, a per-criterion assessment
 * with where each judgement came from, deficiencies, verification gaps, and
 * required corrections. Accepting closes the handoff for good; it accepts the
 * delegated outcome and never merges, deploys, or approves a feature plan.
 */

type Assessment = Pick<
  HandoffReview,
  'criteria' | 'deficiencies' | 'verificationGaps' | 'requiredCorrections'
>

export const toReview = (row: Row): HandoffReview => {
  const assessment = JSON.parse(String(row.assessment_json)) as Assessment
  return {
    id: String(row.id),
    initiativeId: String(row.initiative_id),
    handoffId: String(row.handoff_id),
    revision: Number(row.revision),
    runId: row.run_id ? String(row.run_id) : null,
    reviewerConversationId: String(row.reviewer_conversation_id),
    decision: String(row.decision) as HandoffReview['decision'],
    feedback: row.feedback ? String(row.feedback) : null,
    ...assessment,
    createdAt: String(row.created_at),
  }
}

export async function reviewHandoff(props: {
  root: string
  handoffId: string
  actorConversationId: string
  decision: 'accepted' | 'changes_requested'
  feedback?: string
  /** The structured assessment: runId, criteria, deficiencies, verificationGaps, requiredCorrections. */
  assessment?: Record<string, unknown>
}): Promise<{ handoff: ReturnType<typeof readHandoffRow>; review: HandoffReview }> {
  const input = parseInput({
    schema: handoffReviewInputSchema,
    value: {
      ...props.assessment,
      decision: props.decision,
      ...(props.feedback ? { feedback: props.feedback } : {}),
    },
  })
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readHandoffRow({ store, handoffId: props.handoffId })
  if (props.actorConversationId !== existing.managerConversationId)
    throw rejected('Only the handoff’s own Manager can review it.')
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  const at = now()
  const id = newId()
  runTransaction({
    database: store.database,
    run: () => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      assertHandoffTransition({ from: handoff.status, to: input.decision })
      const run = input.runId
        ? (store.database
            .prepare(
              'SELECT id, revision, status FROM handoff_runs WHERE id = ? AND handoff_id = ?',
            )
            .get(input.runId, handoff.id) as
            | { id: string; revision: number; status: string }
            | undefined)
        : (store.database
            .prepare(
              "SELECT id, revision, status FROM handoff_runs WHERE handoff_id = ? AND revision = ? AND status IN ('completed', 'failed', 'interrupted') ORDER BY completed_at DESC, id DESC LIMIT 1",
            )
            .get(handoff.id, handoff.currentRevision) as
            | { id: string; revision: number; status: string }
            | undefined)
      if (input.runId && !run) throw rejected('The run does not belong to this handoff.')
      if (run && Number(run.revision) !== handoff.currentRevision)
        throw rejected('Review the attempt of the current revision.')
      store.database
        .prepare(
          'UPDATE handoffs SET status = ?, updated_at = ?, closed_at = ? WHERE id = ?',
        )
        .run(input.decision, at, input.decision === 'accepted' ? at : null, handoff.id)
      const assessment: Assessment = {
        criteria: input.criteria,
        deficiencies: input.deficiencies,
        verificationGaps: input.verificationGaps,
        requiredCorrections: input.requiredCorrections,
      }
      store.database
        .prepare(
          `INSERT INTO handoff_reviews (id, project_id, initiative_id, handoff_id, revision, run_id, reviewer_conversation_id, decision, feedback, assessment_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          store.projectId,
          handoff.initiativeId,
          handoff.id,
          handoff.currentRevision,
          run?.id ?? null,
          handoff.managerConversationId,
          input.decision,
          input.feedback ?? null,
          JSON.stringify(assessment),
          at,
        )
      const actor: HandoffActor = {
        kind: 'conversation',
        conversationId: handoff.managerConversationId,
      }
      recordEvent({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        ...(run ? { runId: run.id } : {}),
        type:
          input.decision === 'accepted' ? 'implementation_accepted' : 'changes_requested',
        actor,
        occurredAt: at,
        revision: handoff.currentRevision,
        details: {
          reviewId: id,
          ...(input.feedback ? { feedback: input.feedback } : {}),
        },
      })
    },
  })
  return {
    handoff: readHandoffRow({ store, handoffId: props.handoffId }),
    review: readReview({ store, reviewId: id }),
  }
}

function readReview(props: { store: HandoffStore; reviewId: string }): HandoffReview {
  return toReview(
    props.store.database
      .prepare('SELECT * FROM handoff_reviews WHERE id = ?')
      .get(props.reviewId) as Row,
  )
}

/** Every review of a handoff, oldest first. */
export function listHandoffReviews(props: { store: HandoffStore; handoffId: string }): {
  reviews: HandoffReview[]
} {
  return {
    reviews: (
      props.store.database
        .prepare(
          'SELECT * FROM handoff_reviews WHERE project_id = ? AND handoff_id = ? ORDER BY created_at, id LIMIT 200',
        )
        .all(props.store.projectId, props.handoffId) as Row[]
    ).map(toReview),
  }
}

/** The latest review of one attempt, if the Manager reviewed it. */
export function readRunReview(props: { store: HandoffStore; runId: string }): {
  review: HandoffReview | null
} {
  const row = props.store.database
    .prepare(
      'SELECT * FROM handoff_reviews WHERE run_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    )
    .get(props.runId) as Row | undefined
  return { review: row ? toReview(row) : null }
}
