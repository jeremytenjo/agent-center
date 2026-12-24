import {
  loadContent,
  mutateContent,
} from '../../../../../content/contentIndex/contentIndex'
import { contentError } from '../../../../../content/contentRepository/utils/contentFiles'
import type { Job } from '../../../publishingJob/publishingJob'
import type { PublicationEditsContext } from '../../publicationEdits'

/** Marks a deleted publication withdrawn in the entry's history. */
export async function withdrawPublication(props: {
  edits: PublicationEditsContext
  row: Job
}) {
  const { project } = props.edits
  const { entry } = await loadContent({ project, id: props.row.content_id })
  const record = entry.metadata.publications.find((item) => item.id === props.row.id)
  if (!record || record.status === 'withdrawn') return
  if (!entry.token)
    contentError({ message: 'The repository content has no current revision token.' })
  const publications = entry.metadata.publications.map((item) =>
    item.id === props.row.id ? { ...item, status: 'withdrawn' as const } : item,
  )
  await mutateContent({
    project,
    request: {
      action: 'update',
      id: entry.id,
      expected: entry.token,
      fields: {
        publications,
        // Withdrawing the last live destination takes the post out of published.
        ...(entry.metadata.status === 'published' &&
        !publications.some((item) => item.status === 'published')
          ? { status: 'approved' as const }
          : {}),
      },
    },
  })
}
