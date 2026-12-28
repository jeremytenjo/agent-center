import type { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { PublishingFailure } from '../publishingAdapters/publishingAdapters'
import { PORTFOLIO_DESTINATION } from '../portfolioSite/portfolioSite'

type AccountDatabase = ReturnType<typeof getDatabase>['database']

/**
 * SQL condition for a `publishing_accounts` row a project may use, given the
 * row already belongs to the project or is personal. A project's own account
 * always counts. A personal (global) social account counts only once the
 * project selected it. The personal portfolio counts unless the project
 * unlinked it or linked its own. Binds the project id three times.
 */
export const availableInProject = `(publishing_accounts.project_id IS NOT NULL
  OR (publishing_accounts.destination != '${PORTFOLIO_DESTINATION}'
    AND EXISTS (SELECT 1 FROM publishing_account_projects c
      WHERE c.account_id = publishing_accounts.id AND c.project_id = ? AND c.selected = 1))
  OR (publishing_accounts.destination = '${PORTFOLIO_DESTINATION}'
    AND NOT EXISTS (SELECT 1 FROM publishing_account_projects c
      WHERE c.account_id = publishing_accounts.id AND c.project_id = ? AND c.selected = 0)
    AND NOT EXISTS (SELECT 1 FROM publishing_accounts own
      WHERE own.destination = '${PORTFOLIO_DESTINATION}' AND own.project_id = ?
        AND own.connected = 1)))`

type Row = { id: string; project_id: string | null; destination: string }

/** Selects global accounts for one project, or takes accounts out of it. */
export function projectAccountChoices(props: {
  database: AccountDatabase
  projectId: string
  /** Finds a connected account in this project's scope, selected or not. */
  findAny: (id: string) => { row: Row }
  disconnect: (props: { id: string }) => { disconnected: boolean }
}) {
  const { database, projectId } = props
  const choose = (id: string, selected: 0 | 1) =>
    database
      .prepare(`
      INSERT INTO publishing_account_projects(account_id, project_id, selected) VALUES (?, ?, ?)
      ON CONFLICT(account_id, project_id) DO UPDATE SET selected = excluded.selected
    `)
      .run(id, projectId, selected)

  /**
   * Lets this project use a global account. For the global portfolio this
   * undoes an earlier unlink in the project.
   */
  function selectForProject(input: { id: string }) {
    const { row } = props.findAny(input.id)
    if (row.project_id)
      throw new PublishingFailure(
        'rejected',
        'Only a global account can be selected for a project.',
      )
    choose(row.id, 1)
    return { selectedForProject: true }
  }

  /**
   * Takes an account out of this project only. A project's own account is
   * disconnected; a global account stays as it is everywhere else.
   */
  function removeFromProject(input: { id: string }) {
    const { row } = props.findAny(input.id)
    if (row.project_id) return props.disconnect({ id: row.id })
    if (row.destination === PORTFOLIO_DESTINATION) choose(row.id, 0)
    else
      database
        .prepare(
          'DELETE FROM publishing_account_projects WHERE account_id = ? AND project_id = ?',
        )
        .run(row.id, projectId)
    return { removedFromProject: true }
  }

  return { selectForProject, removeFromProject }
}
