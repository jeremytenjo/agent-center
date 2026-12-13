import { contentApi, mutateEntry, type StudioEntry } from '../../../studioApi'
import type { EditorialStatus } from '../postStatus/postStatus'

/**
 * Moves a post to another editorial status by hand. Loads the post first so the
 * write carries its current token; archiving and restoring use their own actions.
 */
export async function movePost(props: {
  projectId: string
  id: string
  status: EditorialStatus
}) {
  const { entry } = await contentApi<{ entry: StudioEntry }>({
    body: { operation: 'load', projectId: props.projectId, id: props.id },
  })
  const existing = { id: props.id, expected: entry.token }
  if (entry.metadata.status === props.status) return { entry }
  if (props.status === 'archived')
    return mutateEntry({
      projectId: props.projectId,
      mutation: { action: 'archive', ...existing },
    })
  if (entry.metadata.status === 'archived')
    return mutateEntry({
      projectId: props.projectId,
      mutation: { action: 'restore', ...existing, status: props.status },
    })
  return mutateEntry({
    projectId: props.projectId,
    mutation: { action: 'update', ...existing, fields: { status: props.status } },
  })
}
