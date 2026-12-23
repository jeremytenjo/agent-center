import { openSpool } from '../spoolStore/spoolStore'
import type {
  ActivityProject,
  ProjectLocation,
} from '../../projectActivity/projectActivity'
import type { ConversationScope } from '../../conversationContext/conversationContext'
import { getDatabase } from '../../../database/databaseConnection/databaseConnection'
import { rootFilter, matchLocation } from '../spoolStore/spoolStore'

export function readActivityIntakeDiagnostics(props: { root: string }) {
  const { database } = openSpool(props)
  const summary = database
    .prepare('SELECT rows, bytes, rejected, last_reason FROM intake_totals WHERE id = 1')
    .get()
  const oldest = database
    .prepare('SELECT queued_at FROM intake ORDER BY seq LIMIT 1')
    .get()
  return {
    pendingBatches: Number(summary?.rows ?? 0),
    blockedBatches: Number(
      database.prepare('SELECT COUNT(*) AS count FROM intake WHERE blocked = 1').get()
        ?.count ?? 0,
    ),
    pendingBytes: Number(summary?.bytes ?? 0),
    rejectedRecords: Number(summary?.rejected ?? 0),
    lastRejection: summary?.last_reason ?? null,
    oldestPendingAt: oldest ? new Date(Number(oldest.queued_at)).toISOString() : null,
  }
}

export function readPendingActivityContext(
  props: { project: ActivityProject } & ConversationScope,
): { pending: boolean } {
  try {
    const { database: primary } = getDatabase({
      repositoryRoot: props.project.repositoryRoot,
    })
    const row = primary
      .prepare(
        'SELECT checkout_witness, git_witness FROM activity_locations WHERE root = ? AND project_id = ?',
      )
      .get(props.project.repositoryRoot, props.project.projectId)
    const { database } = openSpool({ root: props.project.repositoryRoot })
    const location: ProjectLocation = {
      root: props.project.repositoryRoot,
      checkoutWitness:
        typeof row?.checkout_witness === 'string' ? row.checkout_witness : undefined,
      gitWitness: typeof row?.git_witness === 'string' ? row.git_witness : undefined,
    }
    const pending = database
      .prepare(`
      SELECT 1 FROM intake WHERE ${rootFilter} AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(payload) THEN payload ELSE '{}' END, '$.batch.coverage') AS coverage
        WHERE json_extract(coverage.value, '$.conversationId') = ? AND COALESCE(json_extract(coverage.value, '$.featureId'), '') = ?
      ) LIMIT 1
    `)
      .get(...matchLocation({ location }), props.conversationId, props.featureId ?? '')
    return { pending: Boolean(pending) }
  } catch {
    return { pending: true }
  }
}
