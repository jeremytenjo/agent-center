import { loadContent } from '../../../../content/contentIndex/contentIndex'
import { contentError } from '../../../../content/contentRepository/utils/contentFiles'
import { runPublishingWorker } from '../../../runPublishingWorker/runPublishingWorker'
import type { PublishingScope } from '../publishingScope/publishingScope'
import type { PublishingRequest } from '../../../../../../../schemas/publishing.schema'

/** Shows, cancels, verifies, reconciles, recovers or removes a publishing job. */
export async function publishingJobRequest(
  scope: PublishingScope<
    Exclude<Extract<PublishingRequest, { jobId: string }>, { selection: unknown }>
  >,
) {
  const { request, project, queue, adapterFor } = scope
  const props = { describe: scope.describe }
  const { job } = queue.details({ id: request.jobId })
  if (request.operation === 'details') {
    const current = await loadContent({ project, id: job.contentId }).catch(
      () => undefined,
    )
    return {
      job,
      current: current
        ? { title: current.entry.metadata.title, body: current.entry.body }
        : undefined,
    }
  }
  if (props.describe)
    return {
      confirmation: {
        title: {
          cancel: 'Cancel publishing job?',
          recover: 'Recover publishing job?',
          verify: 'Check remote publication?',
          reconcile: 'Record the confirmed remote result?',
          remove: 'Delete the live publication?',
        }[request.operation],
        detail: [
          job.title,
          adapterFor(job.destination).label,
          job.diagnostic,
          request.operation === 'reconcile'
            ? (request.evidence.url ?? request.evidence.externalId)
            : undefined,
          request.operation === 'remove'
            ? job.parts.length +
              ' remote part(s) will be deleted at the destination. This cannot be undone.'
            : undefined,
          'Job ' + job.id,
        ]
          .filter(Boolean)
          .join('\n'),
      },
    }
  if (request.operation === 'cancel') return queue.cancel({ id: job.id })
  if (request.operation === 'verify') return queue.verify({ id: job.id })
  if (request.operation === 'remove') return queue.remove({ id: job.id })
  if (
    request.operation === 'reconcile' &&
    Date.parse(request.evidence.publishedAt) > Date.now()
  )
    contentError({ message: 'A recorded publication time must be in the past.' })
  const result =
    request.operation === 'reconcile'
      ? queue.reconcile({
          id: job.id,
          receipt: {
            id: request.evidence.externalId,
            url: request.evidence.url,
            at: request.evidence.publishedAt,
            verification: 'user-confirmed',
          },
        })
      : queue.recover({ id: job.id })
  void runPublishingWorker({ project }).catch(() => undefined)
  return result
}
