import type { HandoffReport } from '../../../../schemas/handoff.schema'
import type { HandoffView } from '../../../../schemas/handoffView.schema'
import { openClarificationStatuses } from '../../../../schemas/handoffClarification.schema'
import { listHandoffClarifications } from '../handoffClarifications/clarificationQueries'
import { listHandoffReviews } from '../handoffReviews/handoffReviews'
import {
  handoffAttention,
  isPermissionPending,
} from '../handoffAttention/handoffAttention'
import { readHandoffWaiting } from '../handoffOverview/handoffOverview'
import { getHandoff } from '../handoffs/handoffs'
import { openHandoffStore, readInitiativeRow, type Row } from '../utils/handoffStore'

const toReport = (row: Row): HandoffReport => ({
  ...(JSON.parse(String(row.report_json)) as HandoffReport),
  id: String(row.id),
  initiativeId: String(row.initiative_id),
  handoffId: String(row.handoff_id),
  revision: Number(row.revision),
  runId: String(row.run_id),
  conversationId: String(row.conversation_id),
  submittedAt: String(row.submitted_at),
})

/**
 * One handoff as the panel and the inline cards show it: its records
 * (revisions, assignments, attempts, deliveries, reports), its initiative,
 * and the derived attention and waiting reasons. The caller resolves the
 * referenced conversations; transcripts stay in the conversation files.
 */
export async function getHandoffView(props: {
  root: string
  handoffId: string
}): Promise<
  Omit<HandoffView, 'conversations' | 'evidence'> & { conversationIds: string[] }
> {
  const details = await getHandoff({ root: props.root, handoffId: props.handoffId })
  const { store } = await openHandoffStore({ root: props.root })
  const initiative = readInitiativeRow({
    store,
    initiativeId: details.handoff.initiativeId,
  })
  const reports = (
    store.database
      .prepare(
        'SELECT * FROM handoff_reports WHERE handoff_id = ? AND project_id = ? ORDER BY submitted_at, id',
      )
      .all(details.handoff.id, store.projectId) as Row[]
  ).map(toReport)
  const latestRun = details.runs.at(-1) ?? null
  const { clarifications } = listHandoffClarifications({
    store,
    handoffId: details.handoff.id,
  })
  const openClarification =
    clarifications.find((item) =>
      (openClarificationStatuses as readonly string[]).includes(item.status),
    ) ?? null
  return {
    ...details,
    reports,
    initiative: {
      id: initiative.id,
      title: initiative.title,
      status: initiative.status,
      managerConversationId: initiative.managerConversationId,
      currentScopeVersion: initiative.currentScopeVersion,
    },
    ...handoffAttention({
      handoff: details.handoff,
      initiativeStatus: initiative.status,
      failure: latestRun?.failure,
      clarificationStatus: openClarification?.status ?? null,
      permissionPending: isPermissionPending({ run: latestRun }).pending,
    }),
    waiting: readHandoffWaiting({
      store,
      handoff: details.handoff,
      initiative,
      latestRun,
      clarificationStatus: openClarification?.status ?? null,
    }).waiting,
    clarifications,
    reviews: listHandoffReviews({ store, handoffId: details.handoff.id }).reviews,
    conversationIds: [
      ...new Set([
        details.handoff.managerConversationId,
        ...details.assignments.map((assignment) => assignment.conversationId),
        ...details.runs.map((run) => run.destinationConversationId),
      ]),
    ],
  }
}
