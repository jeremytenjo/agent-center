import type { DatabaseSync } from 'node:sqlite'
import { runTransaction } from '../../../../../../../../core/database/runTransaction/runTransaction'
import type { GeneratedDraft } from '../../saveContentGeneration'

/** Records the saved entry on the run and marks its opportunities converted. */
export function markGenerationSaved(props: {
  database: DatabaseSync
  projectId: string
  id: string
  writeId: string
  draft: GeneratedDraft
}) {
  const { database, projectId, writeId, draft } = props
  runTransaction({
    database,
    run: () => {
      database
        .prepare(`
          UPDATE content_generation_runs SET state = 'saved', content_id = ?, updated_at = ?, edit_json = NULL
          WHERE project_id = ? AND id = ? AND state = 'saving'
        `)
        .run(writeId, Date.now(), projectId, props.id)
      draft.references.opportunities.forEach((opportunity) =>
        database
          .prepare(`
          UPDATE content_opportunities SET status = 'converted' WHERE project_id = ? AND id = ?
          AND status IN ('selected', 'suggested')
        `)
          .run(projectId, opportunity),
      )
    },
  })
}
