import type { getDatabase } from '../../../../../database/databaseConnection/databaseConnection'
import type { GitObservation } from '../../../contract'
import type { GitSnapshot } from '../../reconcileGitActivity'

/**
 * The commits to start indexing from: new feature evidence, changed ref and
 * HEAD tips, revisions the observations mention, and the previous snapshot's
 * pending frontier and unavailable objects.
 */
export function collectGitSeeds(props: {
  database: ReturnType<typeof getDatabase>['database']
  projectId: string
  refs: GitSnapshot['refs']
  heads: GitSnapshot['heads']
  observations: { event: GitObservation }[]
  previous?: GitSnapshot
  deepened: boolean
}): { seeds: string[]; featureCursor: number } {
  const { previous, deepened } = props
  const featureRows = props.database
    .prepare(`
    SELECT rowid, oid FROM activity_git_feature_evidence
    WHERE project_id = ? AND rowid > ? AND oid IS NOT NULL ORDER BY rowid LIMIT 500
  `)
    .all(props.projectId, previous?.featureCursor ?? 0)
  const changedTips = [
    ...featureRows.map((row) => String(row.oid)),
    ...Object.entries(props.refs).flatMap(([ref, value]) =>
      value.commit && (deepened || previous?.refs[ref]?.commit !== value.commit)
        ? [value.commit]
        : [],
    ),
    ...Object.entries(props.heads).flatMap(([id, head]) =>
      head.oid && (deepened || previous?.heads[id]?.oid !== head.oid) ? [head.oid] : [],
    ),
    ...props.observations.flatMap(({ event }) =>
      [event.oid, event.previousOid].filter((oid): oid is string =>
        Boolean(oid && !event.ref?.startsWith('refs/tags/')),
      ),
    ),
  ]
  return {
    seeds: [
      ...new Set([
        ...changedTips,
        ...(previous?.frontier ?? []),
        ...(previous?.unavailable ?? []),
      ]),
    ],
    featureCursor: Number(featureRows.at(-1)?.rowid ?? previous?.featureCursor ?? 0),
  }
}
