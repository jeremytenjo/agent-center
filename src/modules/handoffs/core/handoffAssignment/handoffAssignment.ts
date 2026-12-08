import { createHash } from 'node:crypto'

import { getAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import { isAgentCenterError } from '../../../../core/errors/AgentCenterError'
import type { AgentConversation } from '../../../../schemas/agentType.schema'
import type { Handoff } from '../../../../schemas/handoff.schema'
import { requireDestinationConversation } from '../handoffConversations/handoffConversations'
import { activeRunStatuses } from '../handoffLifecycle/handoffLifecycle'
import { readHandoffRow, type HandoffStore } from '../utils/handoffStore'

/**
 * Where a queued handoff should run. Agent Center decides deterministically,
 * from relationships the Manager recorded (`relatedHandoffId`, earlier
 * revisions) and the conversations' current state; it never asks a model.
 */
export type HandoffAssignmentPlan =
  | { kind: 'reuse'; conversationId: string; reason: string; skipped: string[] }
  | {
      kind: 'create'
      conversationId: string
      title: string
      reason: string
      skipped: string[]
    }
  | { kind: 'wait'; conversationId?: string; reason: string }
  | { kind: 'blocked'; reason: string }

const active = activeRunStatuses.map((status) => `'${status}'`).join(', ')

/** A stable conversation id for the handoff's next new destination. */
export function plannedConversationId(props: {
  handoffId: string
  assignmentCount: number
}): { conversationId: string } {
  const hex = createHash('sha256')
    .update(`handoff-destination:${props.handoffId}:${props.assignmentCount}`)
    .digest('hex')
  return {
    conversationId: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`,
  }
}

const lastRunDestination = (props: { store: HandoffStore; handoffId: string }) =>
  (
    props.store.database
      .prepare(
        "SELECT destination_conversation_id FROM handoff_runs WHERE handoff_id = ? AND status <> 'cancelled' ORDER BY created_at DESC, id DESC LIMIT 1",
      )
      .get(props.handoffId) as { destination_conversation_id: string } | undefined
  )?.destination_conversation_id ?? null

/** Another handoff's run holds this conversation. */
const reservedByOther = (props: {
  store: HandoffStore
  conversationId: string
  handoffId: string
}): boolean =>
  Boolean(
    props.store.database
      .prepare(
        `SELECT 1 FROM handoff_runs WHERE project_id = ? AND destination_conversation_id = ? AND handoff_id <> ? AND status IN (${active})`,
      )
      .get(props.store.projectId, props.conversationId, props.handoffId),
  )

async function readConversation(props: {
  root: string
  conversationId: string
}): Promise<AgentConversation | null> {
  try {
    return await getAgentConversation({ root: props.root, id: props.conversationId })
  } catch (error) {
    if (isAgentCenterError(error)) return null
    throw error
  }
}

/**
 * Whether another handoff is already executing in the shared project root.
 * Conversations without their own worktree all edit the same checkout, so two
 * of them must not implement at the same time.
 */
async function sharedRootBusy(props: {
  root: string
  store: HandoffStore
  handoffId: string
}): Promise<boolean> {
  const others = props.store.database
    .prepare(
      `SELECT destination_conversation_id FROM handoff_runs WHERE project_id = ? AND handoff_id <> ? AND status IN (${active})`,
    )
    .all(props.store.projectId, props.handoffId) as {
    destination_conversation_id: string
  }[]
  const conversations = await Promise.all(
    others.map((row) =>
      readConversation({
        root: props.root,
        conversationId: row.destination_conversation_id,
      }),
    ),
  )
  return conversations.some((conversation) => conversation?.agentWorktree === false)
}

/**
 * Plans the destination of a queued handoff:
 * 1. its current destination, when still eligible;
 * 2. the conversation that ran its previous revision, for continuity;
 * 3. the conversation of the related handoff the Manager named;
 * 4. otherwise a new Task conversation with the Task defaults.
 * A preferred conversation that another handoff holds makes this one wait
 * rather than start a parallel conversation. A preferred conversation that is
 * archived while it holds earlier work in its own worktree blocks the handoff:
 * a replacement would not see those changes.
 */
export async function planHandoffAssignment(props: {
  root: string
  store: HandoffStore
  handoff: Handoff
  newConversationUsesWorktree: boolean
  /** The Manager asked for a fresh conversation instead of continuing earlier work. */
  preferNewConversation?: boolean
}): Promise<{ plan: HandoffAssignmentPlan }> {
  const { handoff, store } = props
  const related = handoff.relatedHandoffId
    ? readHandoffRow({ store, handoffId: handoff.relatedHandoffId })
    : null
  const candidates = [
    {
      id: handoff.destinationConversationId,
      reason: 'current destination',
      continuity: false,
    },
    {
      id: lastRunDestination({ store, handoffId: handoff.id }),
      reason: 'ran the previous revision',
      continuity: true,
    },
    {
      id: related?.destinationConversationId ?? null,
      reason: 'implemented the related handoff',
      continuity: true,
    },
    {
      id: related ? lastRunDestination({ store, handoffId: related.id }) : null,
      reason: 'implemented the related handoff',
      continuity: true,
    },
  ].filter(
    (
      candidate,
      index,
      all,
    ): candidate is { id: string; reason: string; continuity: boolean } =>
      !props.preferNewConversation &&
      Boolean(candidate.id) &&
      all.findIndex((other) => other.id === candidate.id) === index,
  )
  const skipped: string[] = []
  for (const candidate of candidates) {
    const conversation = await readConversation({
      root: props.root,
      conversationId: candidate.id,
    })
    try {
      await requireDestinationConversation({
        root: props.root,
        conversationId: candidate.id,
        managerConversationId: handoff.managerConversationId,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (
        candidate.continuity &&
        conversation?.archivedAt &&
        conversation.agentWorktree !== false
      )
        return {
          plan: {
            kind: 'blocked',
            reason: `The conversation that ${candidate.reason} is archived and its worktree may hold that work. Unarchive it, or dispatch again with newConversation set to continue in a new conversation without those changes.`,
          },
        }
      skipped.push(`${candidate.id}: ${message}`)
      continue
    }
    if (reservedByOther({ store, conversationId: candidate.id, handoffId: handoff.id }))
      return {
        plan: {
          kind: 'wait',
          conversationId: candidate.id,
          reason: `The conversation that ${candidate.reason} is running another handoff.`,
        },
      }
    if (
      conversation?.agentWorktree === false &&
      (await sharedRootBusy({ root: props.root, store, handoffId: handoff.id }))
    )
      return {
        plan: {
          kind: 'wait',
          reason: 'Another handoff is running in the shared project checkout.',
        },
      }
    return {
      plan: {
        kind: 'reuse',
        conversationId: candidate.id,
        reason: candidate.reason,
        skipped,
      },
    }
  }
  if (
    !props.newConversationUsesWorktree &&
    (await sharedRootBusy({ root: props.root, store, handoffId: handoff.id }))
  )
    return {
      plan: {
        kind: 'wait',
        reason: 'Another handoff is running in the shared project checkout.',
      },
    }
  const assignmentCount = Number(
    (
      store.database
        .prepare('SELECT COUNT(*) AS total FROM handoff_assignments WHERE handoff_id = ?')
        .get(handoff.id) as { total: number }
    ).total,
  )
  return {
    plan: {
      kind: 'create',
      conversationId: plannedConversationId({ handoffId: handoff.id, assignmentCount })
        .conversationId,
      title: handoff.title.slice(0, 120),
      reason: skipped.length
        ? 'no earlier conversation can continue this work'
        : 'new independent work',
      skipped,
    },
  }
}
