import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

import { projectDataDirectory } from '../../../../../core/storage/projectDataDirectory/projectDataDirectory'

const publisherSchema = z.strictObject({ publishes: z.boolean() })

const publisherFile = (props: { repositoryRoot: string }) =>
  join(projectDataDirectory({ root: props.repositoryRoot }), 'publishing-publisher.json')

/**
 * Whether this Mac publishes the project's scheduled posts. Post schedules are
 * committed, so every Mac with the project sees them; only the Mac chosen here
 * schedules and sends them. A local setting, on unless turned off on this Mac.
 */
export function readPublishesHere(props: { repositoryRoot: string }): {
  publishes: boolean
} {
  try {
    const parsed = publisherSchema.safeParse(
      JSON.parse(readFileSync(publisherFile(props), 'utf8')),
    )
    if (parsed.success) return parsed.data
  } catch {
    /* Missing: this Mac publishes. */
  }
  return { publishes: true }
}

/** Chooses whether this Mac publishes the project's scheduled posts, after the desktop's confirmation. */
export function setPublishesHere(props: {
  repositoryRoot: string
  enabled: boolean
  describe?: boolean
}) {
  if (props.describe)
    return {
      confirmation: props.enabled
        ? {
            title: 'Publish this project’s scheduled posts from this Mac?',
            detail:
              'This Mac schedules and sends the posts planned in this project. Turn this off on every other Mac with the project, so each post is sent once.',
          }
        : {
            title: 'Stop publishing this project’s scheduled posts from this Mac?',
            detail:
              'Planned posts stay in the project and another Mac with this turned on sends them. Sends this Mac already scheduled still go out.',
          },
    }
  const file = publisherFile(props)
  mkdirSync(projectDataDirectory({ root: props.repositoryRoot }), {
    recursive: true,
    mode: 0o700,
  })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify({ publishes: props.enabled }, null, 2)}\n`, {
    mode: 0o600,
  })
  renameSync(temporary, file)
  return { publishes: props.enabled }
}
