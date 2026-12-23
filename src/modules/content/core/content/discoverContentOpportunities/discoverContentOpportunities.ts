import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'

import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

import { projectOpportunity } from './projectOpportunity/projectOpportunity'

export function discoverContentOpportunities(props: {
  project: ActivityProject
  limit?: number
}) {
  if (readBoundFeature().featureId) return { checked: 0, changed: 0 }
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  return runTransaction({
    database,
    run: () => {
      const limit = props.limit ?? 24
      const queued = database
        .prepare(
          'SELECT context_key FROM content_opportunity_queue WHERE project_id = ? ORDER BY rowid LIMIT ?',
        )
        .all(props.project.projectId, limit)
      const older =
        queued.length < limit
          ? database
              .prepare(`
          SELECT context_key FROM content_opportunities
          WHERE project_id = ? AND fingerprint <> '' AND json_type(data, '$.brief') IS NULL
          AND NOT EXISTS (SELECT 1 FROM content_opportunity_queue queue
            WHERE queue.project_id = content_opportunities.project_id
              AND queue.context_key = content_opportunities.context_key)
          ORDER BY priority DESC, id LIMIT ?
        `)
              .all(props.project.projectId, limit - queued.length)
          : []
      const remove = database.prepare(
        'DELETE FROM content_opportunity_queue WHERE project_id = ? AND context_key = ?',
      )
      let changed = 0
      const work = [...queued, ...older]
      work.forEach((row) => {
        const contextKey = String(row.context_key)
        changed += projectOpportunity({
          project: props.project,
          database,
          contextKey,
        }).changed
        remove.run(props.project.projectId, contextKey)
      })
      return { checked: work.length, changed }
    },
  }).result
}
