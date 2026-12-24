import type { getDatabase } from '../../../../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../../../database/runTransaction/runTransaction'
import type { GitObservation } from '../../../contract'
import type { IndexedGitCommit } from '../../../readGitRepository/readGitRepository'
import type { GitSnapshot } from '../../reconcileGitActivity'

/**
 * Stores new commits, events and the snapshot in one transaction, unless
 * another collector moved the checkpoint since `raw` was read.
 */
export function writeGitSnapshot(props: {
  database: ReturnType<typeof getDatabase>['database']
  key: readonly [string, string, string]
  raw?: string
  projectId: string
  repositoryId: string
  loaded: IndexedGitCommit[]
  observations: { key: string; event: GitObservation }[]
  snapshot: GitSnapshot
}): { commits: number; events: number; deferred: boolean } {
  const { database } = props
  return runTransaction({
    database,
    run: () => {
      const current = database
        .prepare(
          'SELECT cursor FROM activity_checkpoints WHERE project_id = ? AND processor = ? AND source_key = ?',
        )
        .get(...props.key)?.cursor
      if (current !== props.raw) return { commits: 0, events: 0, deferred: true }
      const commitStatement = database.prepare(`
      INSERT INTO activity_git_commits VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, repository_id, oid) DO UPDATE SET
        authored_at = excluded.authored_at, committed_at = excluded.committed_at,
        subject = excluded.subject, message = excluded.message, parents_json = excluded.parents_json,
        paths_json = excluded.paths_json, session_tokens = excluded.session_tokens,
        classification = excluded.classification, complete = excluded.complete
      WHERE excluded.complete > activity_git_commits.complete
    `)
      props.loaded.forEach((commit) =>
        commitStatement.run(
          props.projectId,
          props.repositoryId,
          commit.oid,
          commit.authoredAt,
          commit.committedAt,
          commit.subject,
          commit.message,
          JSON.stringify(commit.parents),
          JSON.stringify(commit.paths),
          JSON.stringify(commit.sessionTokens),
          commit.classification,
          Number(commit.complete),
        ),
      )
      const eventStatement = database.prepare(
        'INSERT OR IGNORE INTO activity_git_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      let events = 0
      props.observations.forEach(({ key, event }) => {
        events += Number(
          eventStatement.run(
            props.projectId,
            props.repositoryId,
            key,
            event.occurredAt,
            event.kind,
            event.source,
            event.ref ?? null,
            event.checkoutId ?? null,
            event.oid ?? null,
            event.previousOid ?? null,
            JSON.stringify(event),
          ).changes,
        )
      })
      database
        .prepare(`
      INSERT INTO activity_checkpoints VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, processor, source_key) DO UPDATE SET cursor = excluded.cursor
    `)
        .run(...props.key, JSON.stringify(props.snapshot))
      return { commits: props.loaded.length, events, deferred: false }
    },
  }).result
}
