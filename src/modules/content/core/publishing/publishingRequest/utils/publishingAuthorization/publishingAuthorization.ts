import { runPublishingWorker } from '../../../runPublishingWorker/runPublishingWorker'
import { prepareApprovedPreviews } from '../../../publishingBatch/publishingBatch'
import type { PublishingScope, RequestFor } from '../publishingScope/publishingScope'

/** Queues every approved preview of a post, or describes the confirmation. */
export async function authorizeAllPublishing(
  scope: PublishingScope<RequestFor<'authorize-all'>>,
) {
  const { request, project, projectName, queue, adapterFor } = scope
  const props = { describe: scope.describe }
  const { prepared } = await prepareApprovedPreviews({
    project,
    selections: request.selections,
    adapterFor,
    label: ({ adapter }) => adapter.label,
  })
  if (props.describe) {
    const first = prepared[0]!.preview.payload
    return {
      confirmation: {
        title:
          (first.scheduledAt
            ? 'Authorize scheduled publication to '
            : 'Publish now to ') +
          prepared.length +
          (prepared.length === 1 ? ' destination?' : ' destinations?'),
        detail: [
          first.title,
          'Project ' + projectName,
          first.scheduledAt
            ? new Intl.DateTimeFormat(undefined, {
                dateStyle: 'medium',
                timeStyle: 'long',
                timeZone: first.timeZone,
              }).format(new Date(first.scheduledAt))
            : undefined,
          '',
          ...prepared.map(
            (item) =>
              '• ' +
              item.adapter.label +
              ' · ' +
              (item.preview.account?.displayName ?? 'Unknown account') +
              ' · ' +
              item.preview.payload.text.length +
              ' post(s) · ' +
              item.preview.payload.media.length +
              ' attachment(s) · preview ' +
              item.preview.fingerprint.slice(0, 12),
          ),
        ]
          .filter((line) => line !== undefined)
          .join('\n'),
      },
    }
  }
  const results = prepared.map((item) => queue.submit({ preview: item.preview }))
  void runPublishingWorker({ project }).catch(() => undefined)
  return { queued: results.length, results }
}
