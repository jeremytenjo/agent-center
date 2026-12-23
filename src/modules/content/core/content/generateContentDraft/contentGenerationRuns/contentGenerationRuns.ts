import type { DatabaseSync } from 'node:sqlite'
import { contentError } from '../../contentRepository/utils/contentFiles'
import type { GeneratedDraft } from '../saveContentGeneration/saveContentGeneration'

export const instructionVersion = 1

export const abandonedAfter = 20 * 60_000

export function getRun(props: { database: DatabaseSync; projectId: string; id: string }) {
  const row = props.database
    .prepare('SELECT * FROM content_generation_runs WHERE project_id = ? AND id = ?')
    .get(props.projectId, props.id)
  if (!row || !row.result)
    contentError({
      message: 'This generation is unavailable or its sources were invalidated.',
    })
  return { row, draft: JSON.parse(String(row.result)) as GeneratedDraft }
}
