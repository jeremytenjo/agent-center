import { contentError } from '../../../../content/contentRepository/utils/contentFiles'
import { publishingPreview } from '../../../publishingPreview/publishingPreview'
import { runPublishingWorker } from '../../../runPublishingWorker/runPublishingWorker'
import type { PublishingScope } from '../publishingScope/publishingScope'
import type { PublishingRequest } from '../../../../../../../schemas/publishing.schema'

/**
 * Previews, edits, schedules or records one destination of a post. Every
 * change needs the approved preview fingerprint to still match.
 */
export async function publishingSelectionRequest(
  scope: PublishingScope<Extract<PublishingRequest, { selection: unknown }>>,
) {
  const { request, project, projects, queue, adapterFor } = scope
  const props = { describe: scope.describe }
  const adapter = adapterFor(request.selection.destination)
  const { preview } = await publishingPreview({
    project,
    selection: request.selection,
    adapter,
  })
  if (request.operation === 'preview') return { preview }
  if (request.fingerprint !== preview.fingerprint || preview.errors.length)
    contentError({
      message:
        preview.errors.join(' ') ||
        'The approved preview changed. Prepare a fresh preview.',
    })
  const payload = preview.payload
  if (request.operation === 'update') {
    const { job } = queue.details({ id: request.jobId })
    if (props.describe)
      return {
        confirmation: {
          title: 'Edit the live publication?',
          detail: [
            payload.title,
            adapter.label + ' · ' + (preview.account?.displayName ?? 'Unknown account'),
            job.parts[0]?.url ?? job.parts[0]?.id,
            'The destination replaces the published text with the approved preview.',
            'Approved preview ' + preview.fingerprint.slice(0, 12),
            ...preview.warnings.slice(0, 5),
          ]
            .filter(Boolean)
            .join('\n'),
        },
      }
    return queue.update({ id: job.id, preview })
  }
  const isManual = request.operation === 'record'
  const replacing = request.operation === 'reschedule' ? request.jobId : undefined
  if (replacing) queue.details({ id: replacing })
  if (
    isManual
      ? Boolean(payload.accountId || payload.scheduledAt)
      : !payload.accountId || !adapter.publish
  )
    contentError({
      message: 'Select the appropriate manual or connected account before continuing.',
    })
  if (isManual && Date.parse(request.evidence.publishedAt) > Date.now())
    contentError({ message: 'A recorded publication time must be in the past.' })
  if (props.describe)
    return {
      confirmation: {
        title: replacing
          ? 'Authorize a new publication time?'
          : isManual
            ? 'Record manual publication?'
            : payload.scheduledAt
              ? 'Authorize scheduled publication?'
              : 'Authorize publication now?',
        detail: [
          payload.title,
          adapter.label + ' · ' + (preview.account?.displayName ?? 'Manual publication'),
          'Project ' +
            (projects.find((item) => item.projectId === project.projectId)?.name ??
              project.projectId),
          payload.scheduledAt
            ? new Intl.DateTimeFormat(undefined, {
                dateStyle: 'medium',
                timeStyle: 'long',
                timeZone: payload.timeZone,
              }).format(new Date(payload.scheduledAt))
            : undefined,
          isManual ? request.evidence.url : undefined,
          isManual ? request.evidence.externalId : undefined,
          isManual ? new Date(request.evidence.publishedAt).toLocaleString() : undefined,
          payload.text.length +
            ' segment(s) · ' +
            payload.media.length +
            ' attachment(s)',
          'Approved preview ' + preview.fingerprint.slice(0, 12),
          ...preview.warnings.slice(0, 5),
        ]
          .filter(Boolean)
          .join('\n'),
      },
    }
  const result = queue.submit({
    preview,
    replaces: replacing,
    receipt: isManual
      ? {
          id: request.evidence.externalId,
          url: request.evidence.url,
          at: request.evidence.publishedAt,
          verification: 'user-confirmed',
        }
      : undefined,
  })
  void runPublishingWorker({ project }).catch(() => undefined)
  return result
}
