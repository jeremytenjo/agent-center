import type { DatabaseSync } from 'node:sqlite'
import type { ActivityProject } from '../../../../../../../core/activity/projectActivity/projectActivity'
import { loadContent, mutateContent } from '../../../../content/contentIndex/contentIndex'
import { contentError } from '../../../../content/contentRepository/utils/contentFiles'
import type { PublicationReceipt } from '../../../publishingAdapters/publishingAdapters'
import type { Job } from '../../publishingJob/publishingJob'
import { sameSend } from '../../../postSchedule/postSchedule'

/** Writes a finished job's receipts into the entry's publication history, then closes the job. */
export async function recordPublication(props: {
  project: ActivityProject
  database: DatabaseSync
  row: Job
}) {
  const { project, database } = props
  const receipts = JSON.parse(props.row.receipts) as PublicationReceipt[]
  const primary = receipts[0]
  const { entry } = await loadContent({ project, id: props.row.content_id })
  const publications = entry.metadata.publications
  const previous = publications.find((item) => item.id === props.row.id)
  const status = primary.draft ? 'draft' : 'published'
  if (!entry.token)
    contentError({ message: 'The repository content has no current revision token.' })
  // The post's committed schedule entry is done once its publication is recorded.
  const schedule = entry.metadata.schedule.filter(
    (send) =>
      !sameSend(send, {
        destination: props.row.destination,
        scheduledAt: new Date(props.row.due_at).toISOString(),
      }),
  )
  if (
    schedule.length !== entry.metadata.schedule.length ||
    previous?.verification !== primary.verification ||
    previous.fingerprint !== props.row.fingerprint ||
    previous.status !== status ||
    previous.url !== primary.url
  ) {
    await mutateContent({
      project,
      request: {
        action: 'update',
        id: entry.id,
        expected: entry.token,
        fields: {
          ...(schedule.length !== entry.metadata.schedule.length ? { schedule } : {}),
          publications: [
            ...publications.filter((item) => item.id !== props.row.id),
            {
              id: props.row.id,
              destination: props.row.destination,
              accountId: props.row.account_id ?? undefined,
              status,
              publishedAt: primary.draft ? undefined : primary.at,
              url: primary.url,
              externalId: primary.id,
              fingerprint: props.row.fingerprint,
              payloadFingerprint: props.row.duplicate_key,
              verification: primary.verification,
              parts:
                receipts.length > 1
                  ? receipts.map((receipt) => ({
                      externalId: receipt.id,
                      url: receipt.url,
                    }))
                  : undefined,
            },
          ],
        },
      },
    })
  }
  database
    .prepare(`
    UPDATE publishing_jobs SET status = ?, claim = NULL, lease_until = NULL, diagnostic = NULL
    WHERE id = ? AND claim = ? AND status = 'recording'
  `)
    .run(status, props.row.id, props.row.claim)
}
