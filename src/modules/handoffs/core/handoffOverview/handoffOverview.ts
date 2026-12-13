import type { SQLInputValue } from 'node:sqlite'

import type {
  Handoff,
  HandoffRun,
  HandoffStatus,
  Initiative,
} from '../../../../schemas/handoff.schema'
import type { ClarificationStatus } from '../../../../schemas/handoffClarification.schema'
import { readOpenClarificationStatuses } from '../handoffClarifications/clarificationRecords'
import {
  handoffOverviewQuerySchema,
  type HandoffFilter,
  type HandoffOverview,
  type HandoffOverviewItem,
  type HandoffRunSummary,
  type HandoffWaiting,
  type InitiativeOverviewItem,
} from '../../../../schemas/handoffView.schema'
import {
  handoffAttention,
  handoffAttentionCountSql,
  isPermissionPending,
  handoffFilterSql,
  initiativeAttention,
  initiativeAttentionSql,
  matchesHandoffFilter,
} from '../handoffAttention/handoffAttention'
import { closedInitiativeStatuses } from '../handoffLifecycle/handoffLifecycle'
import {
  handoffSelect,
  openHandoffStore,
  parseInput,
  rejected,
  toHandoff,
  toInitiative,
  toRun,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'

type Params = Record<string, SQLInputValue>

const list = (values: string[]) => values.map((value) => `'${value}'`).join(', ')

/** Handoffs in scope: all of the project's, or those the conversation manages or was ever assigned. */
// Every correlated lookup names the project first: the handoff and assignment
// indexes lead with project_id, and without it SQLite searched every handoff
// in the project once per initiative (quadratic on long histories).
const handoffScopeSql = `($conversation IS NULL OR h.manager_conversation_id = $conversation OR EXISTS (SELECT 1 FROM handoff_assignments AS a WHERE a.project_id = h.project_id AND a.conversation_id = $conversation AND a.handoff_id = h.id))`
/** Initiatives in scope: the Manager's own, or those holding work assigned to the conversation. */
const initiativeScopeSql = `($conversation IS NULL OR i.manager_conversation_id = $conversation OR EXISTS (SELECT 1 FROM handoffs AS h2 JOIN handoff_assignments AS a2 ON a2.handoff_id = h2.id WHERE h2.project_id = i.project_id AND h2.initiative_id = i.id AND a2.project_id = i.project_id AND a2.conversation_id = $conversation))`
/** Initiative-level attention belongs to the project and to the initiative's own Manager. */
const initiativeOwnSql = `($conversation IS NULL OR i.manager_conversation_id = $conversation)`
const closedRankSql = `(CASE WHEN i.status IN (${list(closedInitiativeStatuses)}) THEN 1 ELSE 0 END)`

const encodeCursor = (props: { rank: number; createdAt: string; id: string }) =>
  Buffer.from(JSON.stringify([props.rank, props.createdAt, props.id])).toString(
    'base64url',
  )

function decodeCursor(props: { cursor?: string }): {
  after: { rank: number; createdAt: string; id: string } | null
} {
  if (!props.cursor) return { after: null }
  try {
    const [rank, createdAt, id] = JSON.parse(
      Buffer.from(props.cursor, 'base64url').toString('utf8'),
    ) as unknown[]
    if (
      typeof rank === 'number' &&
      typeof createdAt === 'string' &&
      typeof id === 'string'
    )
      return { after: { rank, createdAt, id } }
  } catch {
    // Reported below.
  }
  throw rejected('The page cursor is invalid.')
}

const summarize = (run: HandoffRun): HandoffRunSummary => ({
  id: run.id,
  status: run.status,
  revision: run.revision,
  destinationConversationId: run.destinationConversationId,
  createdAt: run.createdAt,
  startedAt: run.startedAt,
  completedAt: run.completedAt,
  failure: run.failure,
})

/** The reason an initiative waits for the person's decision, from its newest decision event. */
export function readDecisionReason(props: {
  store: HandoffStore
  initiativeId: string
}): { reason: string | null } {
  const row = props.store.database
    .prepare(
      `SELECT type, details_json FROM handoff_events
       WHERE initiative_id = ? AND type IN ('initiative_decision_required', 'execution_limit_reached')
       ORDER BY sequence DESC LIMIT 1`,
    )
    .get(props.initiativeId) as { type: string; details_json: string } | undefined
  if (!row) return { reason: null }
  const details = JSON.parse(row.details_json) as { reason?: unknown; limit?: unknown }
  if (typeof details.reason === 'string') return { reason: details.reason }
  return {
    reason:
      row.type === 'execution_limit_reached'
        ? `An execution limit was reached (${String(details.limit ?? 'limit')}).`
        : null,
  }
}

/**
 * Why queued work has not started: the initiative cannot run new work, a run
 * is being started, or the coordinator's newest waiting note since the
 * handoff was last dispatched. Null when it is not waiting.
 */
export function readHandoffWaiting(props: {
  store: HandoffStore
  handoff: Pick<Handoff, 'id' | 'status' | 'attentionReason'>
  initiative: Pick<Initiative, 'status'>
  latestRun: Pick<HandoffRun, 'status'> | null
  clarificationStatus?: ClarificationStatus | null
}): { waiting: HandoffWaiting | null } {
  const { handoff, initiative } = props
  if (handoff.status === 'clarification_required' && !handoff.attentionReason) {
    const paused = !['authorized', 'active'].includes(initiative.status)
      ? ` The initiative is ${initiative.status.replaceAll('_', ' ')}; it continues when work may resume.`
      : ''
    if (props.clarificationStatus === 'awaiting_manager')
      return {
        waiting: {
          reason: `Waiting for the Manager to answer the implementation agent’s question.${paused}`,
          since: null,
        },
      }
    if (props.clarificationStatus === 'answered')
      return {
        waiting: {
          reason: `The Manager answered; delivering it to the implementation run when its runtime and workspace are free.${paused}`,
          since: null,
        },
      }
  }
  if (!['queued', 'ready'].includes(handoff.status) || handoff.attentionReason)
    return { waiting: null }
  if (handoff.status === 'ready')
    return {
      waiting: { reason: 'Ready; the Manager has not dispatched it yet.', since: null },
    }
  if (props.latestRun && ['reserved', 'running'].includes(props.latestRun.status))
    return { waiting: { reason: 'Starting the implementation turn.', since: null } }
  if (!['authorized', 'active'].includes(initiative.status))
    return {
      waiting: {
        reason: `The initiative is ${initiative.status.replaceAll('_', ' ')}; nothing new starts until it can run.`,
        since: null,
      },
    }
  const row = props.store.database
    .prepare(
      `SELECT type, details_json, occurred_at FROM handoff_events
       WHERE handoff_id = ? AND type IN ('dispatch_requested', 'dispatch_waiting')
       ORDER BY sequence DESC LIMIT 1`,
    )
    .get(handoff.id) as
    | { type: string; details_json: string; occurred_at: string }
    | undefined
  if (row?.type === 'dispatch_waiting') {
    const details = JSON.parse(row.details_json) as { reason?: unknown }
    return {
      waiting: {
        reason: typeof details.reason === 'string' ? details.reason : 'Waiting to start.',
        since: row.occurred_at,
      },
    }
  }
  return { waiting: { reason: 'Waiting for Agent Center to start it.', since: null } }
}

/** Orders handoffs by what needs attention or is moving, then by creation, so rows stay put. */
const priorityOf = (item: HandoffOverviewItem): number => {
  if (item.attention) return 0
  const order: Partial<Record<HandoffStatus, number>> = {
    implementing: 1,
    clarification_required: 1,
    queued: 2,
    ready: 2,
    awaiting_review: 3,
    changes_requested: 3,
    draft: 4,
    accepted: 5,
  }
  return order[item.handoff.status] ?? 6
}

function initiativeItem(props: {
  store: HandoffStore
  initiative: Initiative
  conversationId: string | null
  assignedHandoffIds: Set<string>
  filter: HandoffFilter
}): InitiativeOverviewItem | null {
  const { store, initiative } = props
  const handoffs = (
    store.database
      .prepare(`${handoffSelect} WHERE h.initiative_id = ? ORDER BY h.created_at, h.id`)
      .all(initiative.id) as Row[]
  ).map(toHandoff)
  const latestRuns = new Map<string, HandoffRun>()
  ;(
    store.database
      .prepare(
        'SELECT * FROM handoff_runs WHERE initiative_id = ? ORDER BY created_at, id',
      )
      .all(initiative.id) as Row[]
  )
    .map(toRun)
    .forEach((run) => latestRuns.set(run.handoffId, run))
  const inScope = (handoff: Handoff) =>
    !props.conversationId ||
    handoff.managerConversationId === props.conversationId ||
    props.assignedHandoffIds.has(handoff.id)
  const { filter } = props
  const { statuses } = readOpenClarificationStatuses({
    store,
    handoffIds: handoffs.map((handoff) => handoff.id),
  })
  const items = handoffs
    .filter(inScope)
    .map((handoff): HandoffOverviewItem => {
      const run = latestRuns.get(handoff.id) ?? null
      const clarificationStatus = statuses.get(handoff.id) ?? null
      return {
        handoff,
        ...handoffAttention({
          handoff,
          initiativeStatus: initiative.status,
          failure: run?.failure,
          clarificationStatus,
          permissionPending: isPermissionPending({ run }).pending,
        }),
        waiting: readHandoffWaiting({
          store,
          handoff,
          initiative,
          latestRun: run,
          clarificationStatus,
        }).waiting,
        latestRun: run ? summarize(run) : null,
      }
    })
    .filter(
      (item) =>
        matchesHandoffFilter({
          filter,
          status: item.handoff.status,
          attention: item.attention,
        }).matches,
    )
    .map((item, index) => ({ item, index }))
    .sort(
      (left, right) =>
        priorityOf(left.item) - priorityOf(right.item) || left.index - right.index,
    )
    .map(({ item }) => item)
  const ownsInitiative =
    !props.conversationId || initiative.managerConversationId === props.conversationId
  const attention = ownsInitiative
    ? initiativeAttention({
        initiative,
        decisionReason:
          initiative.status === 'awaiting_decision'
            ? readDecisionReason({ store, initiativeId: initiative.id }).reason
            : null,
      }).attention
    : null
  if (filter !== 'all' && !items.length && !(filter === 'attention' && attention))
    return null
  const defined = handoffs.filter((handoff) => handoff.status !== 'cancelled')
  return {
    initiative,
    attention,
    progress: {
      accepted: defined.filter((handoff) => handoff.status === 'accepted').length,
      total: defined.length,
    },
    handoffs: items,
  }
}

/**
 * The Handoffs panel's read model: initiatives grouped with their handoffs,
 * the derived attention and waiting reasons, and summary counts the server
 * computes over every record in scope (so a paged list never undercounts).
 * Initiatives come open first, then newest first, a page at a time; an
 * initiative awaiting authorization is listed even when it has no handoffs.
 * The caller resolves the referenced conversations.
 */
export async function getHandoffOverview(props: {
  root: string
  query?: unknown
}): Promise<
  Omit<HandoffOverview, 'conversations' | 'scope'> & {
    conversationIds: string[]
    /** Whether the scoped conversation manages initiatives or was assigned handoffs. */
    relations: { managed: boolean; assigned: boolean }
  }
> {
  const query = parseInput({
    schema: handoffOverviewQuerySchema,
    value: props.query ?? {},
  })
  const { after } = decodeCursor({ cursor: query.cursor })
  const { store } = await openHandoffStore({ root: props.root })
  const conversation = query.conversationId ?? null
  const scope: Params = { project: store.projectId, conversation }
  const counts = store.database
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN ${handoffFilterSql({ filter: 'active' }).sql} THEN 1 ELSE 0 END), 0) AS active,
         COALESCE(SUM(CASE WHEN ${handoffFilterSql({ filter: 'queued' }).sql} THEN 1 ELSE 0 END), 0) AS queued,
         COALESCE(SUM(CASE WHEN ${handoffFilterSql({ filter: 'completed' }).sql} THEN 1 ELSE 0 END), 0) AS completed,
         COALESCE(SUM(${handoffAttentionCountSql}), 0) AS attention
       FROM handoffs AS h JOIN initiatives AS i ON i.id = h.initiative_id
       WHERE h.project_id = $project AND ${handoffScopeSql}`,
    )
    .get(scope) as Record<string, number>
  const initiativeCount = store.database
    .prepare(
      `SELECT COUNT(*) AS total FROM initiatives AS i
       WHERE i.project_id = $project AND ${initiativeAttentionSql} AND ${initiativeOwnSql}`,
    )
    .get(scope) as { total: number }
  const filterSql =
    query.filter === 'all'
      ? '1'
      : `(EXISTS (SELECT 1 FROM handoffs AS h WHERE h.project_id = i.project_id AND h.initiative_id = i.id AND ${handoffScopeSql} AND ${handoffFilterSql({ filter: query.filter }).sql})${
          query.filter === 'attention'
            ? ` OR (${initiativeAttentionSql} AND ${initiativeOwnSql})`
            : ''
        })`
  const rows = store.database
    .prepare(
      `SELECT i.*, ${closedRankSql} AS closed_rank FROM initiatives AS i
       WHERE i.project_id = $project AND ${initiativeScopeSql} AND ${filterSql}
         AND ($rank IS NULL OR ${closedRankSql} > $rank OR (${closedRankSql} = $rank AND (i.created_at < $createdAt OR (i.created_at = $createdAt AND i.id < $id))))
       ORDER BY closed_rank, i.created_at DESC, i.id DESC
       LIMIT $limit`,
    )
    .all({
      ...scope,
      rank: after?.rank ?? null,
      createdAt: after?.createdAt ?? null,
      id: after?.id ?? null,
      limit: query.limit + 1,
    }) as Row[]
  const assignedHandoffIds = new Set(
    conversation
      ? (
          store.database
            .prepare(
              'SELECT handoff_id FROM handoff_assignments WHERE project_id = ? AND conversation_id = ?',
            )
            .all(store.projectId, conversation) as { handoff_id: string }[]
        ).map((row) => row.handoff_id)
      : [],
  )
  const page = rows.slice(0, query.limit)
  const initiatives = page.flatMap((row) => {
    const item = initiativeItem({
      store,
      initiative: toInitiative(row),
      conversationId: conversation,
      assignedHandoffIds,
      filter: query.filter,
    })
    return item ? [item] : []
  })
  const last = page.at(-1)
  const conversationIds = [
    ...new Set(
      initiatives.flatMap((item) => [
        item.initiative.managerConversationId,
        ...item.handoffs.flatMap((entry) =>
          [
            entry.handoff.destinationConversationId,
            entry.latestRun?.destinationConversationId,
          ].filter((id): id is string => Boolean(id)),
        ),
      ]),
    ),
  ]
  const managed = Boolean(
    conversation &&
    store.database
      .prepare(
        'SELECT 1 FROM initiatives WHERE project_id = ? AND manager_conversation_id = ? LIMIT 1',
      )
      .get(store.projectId, conversation),
  )
  return {
    summary: {
      active: Number(counts.active),
      queued: Number(counts.queued),
      completed: Number(counts.completed),
      attention: Number(counts.attention) + Number(initiativeCount.total),
    },
    initiatives,
    nextCursor:
      rows.length > query.limit && last
        ? encodeCursor({
            rank: Number(last.closed_rank),
            createdAt: String(last.created_at),
            id: String(last.id),
          })
        : null,
    conversationIds,
    relations: { managed, assigned: assignedHandoffIds.size > 0 },
  }
}
