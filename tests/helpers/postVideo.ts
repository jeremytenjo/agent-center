import type { ActivityProject } from '../../src/core/activity/projectActivity/projectActivity'
import {
  loadContent,
  mutateContent,
} from '../../src/modules/content/core/content/contentIndex/contentIndex'

/** The smallest bytes Agent Center accepts as an MP4: an `ftyp` box. */
export const MP4_BYTES = Buffer.from(
  '000000186674797069736f6d0000020069736f6d69736f32',
  'hex',
)

/**
 * Gives a post its video (attached and listed in `media`), because scheduling
 * and publishing refuse a post without one. The body stays as it was.
 */
export async function addPostVideo(props: {
  project: ActivityProject
  id: string
  name?: string
}) {
  const name = props.name ?? 'demo.mp4'
  const { entry } = await loadContent({ project: props.project, id: props.id })
  await mutateContent({
    project: props.project,
    attachment: MP4_BYTES,
    request: { action: 'attach', id: entry.id, expected: entry.token!, name },
  })
  const { entry: attached } = await loadContent({ project: props.project, id: props.id })
  await mutateContent({
    project: props.project,
    request: {
      action: 'update',
      id: attached.id,
      expected: attached.token!,
      fields: {
        status: attached.metadata.status,
        media: [{ path: name, alt: 'A demo with fictional data' }],
      },
    },
  })
  return loadContent({ project: props.project, id: props.id })
}
