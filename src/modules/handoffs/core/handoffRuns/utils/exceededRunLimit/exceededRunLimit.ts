import { readActiveAuthorization, type HandoffStore } from '../../../utils/handoffStore'
import { activeRunStatuses } from '../../../handoffLifecycle/handoffLifecycle'

const activeStatusList = activeRunStatuses.map((status) => `'${status}'`).join(', ')
type Authorization = NonNullable<ReturnType<typeof readActiveAuthorization>>

const count = (props: { store: HandoffStore; sql: string; values: string[] }): number =>
  Number(
    (props.store.database.prepare(props.sql).get(...props.values) as { total: number })
      .total,
  )

/** The first execution limit the next attempt would exceed, if any. */
export function exceededRunLimit(props: {
  store: HandoffStore
  limits: Authorization['limits']
  initiativeId: string
  handoffId: string
}) {
  const { store, limits } = props
  const exceeded = [
    {
      limit: 'maxConcurrentRuns',
      value: limits.maxConcurrentRuns,
      used: count({
        store,
        sql: `SELECT COUNT(*) AS total FROM handoff_runs WHERE initiative_id = ? AND status IN (${activeStatusList})`,
        values: [props.initiativeId],
      }),
    },
    {
      limit: 'maxAttemptsPerHandoff',
      value: limits.maxAttemptsPerHandoff,
      used: count({
        store,
        sql: "SELECT COUNT(*) AS total FROM handoff_runs WHERE handoff_id = ? AND status <> 'cancelled'",
        values: [props.handoffId],
      }),
    },
    {
      limit: 'maxTotalAttempts',
      value: limits.maxTotalAttempts,
      used: count({
        store,
        sql: "SELECT COUNT(*) AS total FROM handoff_runs WHERE initiative_id = ? AND status <> 'cancelled'",
        values: [props.initiativeId],
      }),
    },
  ].find((check) => check.used >= check.value)
  return { exceeded }
}
