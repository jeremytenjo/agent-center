import {
  type PublishingQueueContext,
  maxAttempts,
} from '../publishingQueueContext/publishingQueueContext'
import { jobView, leaseMs } from '../publishingJob/publishingJob'
import {
  type PublishingPayload,
  type PublicationReceipt,
  PublishingFailure,
  type PreparedPublishingMedia,
} from '../../publishingAdapters/publishingAdapters'
import {
  publishingPreview,
  publishingMediaBytes,
  publishingEditorialRevision,
} from '../../publishingPreview/publishingPreview'
import { loadContent } from '../../../content/contentIndex/contentIndex'
import { runTransaction } from '../../../../../../core/database/runTransaction/runTransaction'

export async function processPublishingJob(queue: PublishingQueueContext) {
  const { claim, record, database, find, adapters, accounts, now, project } = queue
  const { row } = claim()
  if (!row) return { processed: false }
  if (row.status === 'recording') {
    try {
      await record({ row })
    } catch {
      database
        .prepare(`
        UPDATE publishing_jobs SET diagnostic = 'Remote references are saved. Restore access to the Markdown or resolve its metadata and retry recording.',
          claim = NULL, lease_until = NULL, status = 'reconcile'
        WHERE id = ? AND claim = ?
      `)
        .run(row.id, row.claim)
    }
    return { processed: true, ...jobView({ row: find({ id: row.id }).row }) }
  }
  const payload = JSON.parse(row.payload) as PublishingPayload
  const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
  let sending = false
  try {
    const adapter = adapters.get(row.destination)
    if (
      !adapter?.publish ||
      !row.account_id ||
      adapter.version !== payload.adapterVersion
    )
      throw new PublishingFailure(
        'rejected',
        'The approved adapter version or account is no longer available.',
      )
    const { account, token } = await accounts.credentials({
      id: row.account_id,
      adapter,
      project,
    })
    const { preview } = await publishingPreview({
      project,
      adapter,
      executing: true,
      selection: {
        contentId: payload.contentId,
        destination: payload.destination,
        accountId: row.account_id,
        options: payload.options,
        media: payload.media.map((asset) => asset.name),
        // Payloads approved before destinations formatted text stored the
        // Markdown segments as their text.
        segments:
          payload.segments ?? (payload.text.length > 1 ? payload.text : undefined),
        scheduledAt: payload.scheduledAt,
        timeZone: payload.timeZone,
      },
    })
    if (preview.errors.length || preview.fingerprint !== row.fingerprint)
      throw new PublishingFailure(
        'rejected',
        'Content, selected media, evidence or account changed. Review the entry and prepare a new approval.',
      )
    const media = payload.media.map((info) => {
      const { bytes, fingerprint } = publishingMediaBytes({
        project,
        entryPath: preview.entryPath,
        name: info.name,
      })
      if (fingerprint !== info.fingerprint)
        throw new PublishingFailure(
          'rejected',
          'A selected attachment changed after approval.',
        )
      return { info, bytes }
    })
    const prepared = (JSON.parse(row.prepared) as PreparedPublishingMedia[]).filter(
      (item) => item.expiresAt > now() + 30_000,
    )
    const prepareMedia = adapter.prepareMedia
    if (prepareMedia && !receipts.length)
      await media.reduce(async (prior, item) => {
        await prior
        if (prepared.some((asset) => asset.name === item.info.name)) return
        const renewed = database
          .prepare(`
        UPDATE publishing_jobs SET lease_until = ? WHERE id = ? AND claim = ? AND status = 'preparing' AND lease_until > ?
      `)
          .run(now() + leaseMs, row.id, row.claim, now())
        if (!renewed.changes)
          throw new PublishingFailure(
            'rejected',
            'Media preparation was cancelled or interrupted.',
          )
        const result = await prepareMedia({
          media: item,
          account,
          token,
          signal: AbortSignal.timeout(180_000),
        })
        prepared.push(result.prepared)
        const saved = database
          .prepare(`
        UPDATE publishing_jobs SET prepared = ? WHERE id = ? AND claim = ? AND status = 'preparing'
      `)
          .run(JSON.stringify(prepared), row.id, row.claim)
        if (!saved.changes)
          throw new PublishingFailure(
            'rejected',
            'Media preparation was cancelled or interrupted.',
          )
      }, Promise.resolve())
    await payload.text.slice(receipts.length).reduce(async (prior) => {
      await prior
      const { entry } = await loadContent({ project, id: payload.contentId })
      if (
        publishingEditorialRevision({ entry }).revision !== payload.revision ||
        (entry.token !== preview.entryToken &&
          payload.media.some(
            (item) =>
              publishingMediaBytes({ project, entryPath: entry.path, name: item.name })
                .fingerprint !== item.fingerprint,
          ))
      )
        throw new PublishingFailure(
          'rejected',
          'The approved content or selected media changed during preparation.',
        )
      if (now() >= row.expires_at)
        throw new PublishingFailure(
          'rejected',
          'The authorized execution window elapsed.',
        )
      if (
        !database
          .prepare(`
        UPDATE publishing_jobs SET status = 'publishing', lease_until = ?
        WHERE id = ? AND claim = ? AND status = 'preparing' AND lease_until > ?
          AND EXISTS (SELECT 1 FROM publishing_accounts WHERE id = ? AND connected = 1)
      `)
          .run(now() + leaseMs, row.id, row.claim, now(), account.id).changes
      )
        throw new PublishingFailure(
          'rejected',
          'The worker no longer holds the job or the account disconnected.',
        )
      sending = true
      const { receipt } = await adapter.publish!({
        payload,
        account,
        token,
        part: receipts.length,
        previous: [...receipts],
        media,
        prepared,
      })
      receipts.push(receipt)
      const complete = receipts.length >= payload.text.length
      if (
        !database
          .prepare(`
        UPDATE publishing_jobs SET receipts = ?, status = ?, lease_until = ? WHERE id = ? AND claim = ?
      `)
          .run(
            JSON.stringify(receipts),
            complete ? 'recording' : 'preparing',
            now() + leaseMs,
            row.id,
            row.claim,
          ).changes
      )
        throw new PublishingFailure(
          'uncertain',
          'The remote response arrived after the worker lost its claim.',
        )
      sending = false
    }, Promise.resolve())
    database
      .prepare(`
      UPDATE publishing_attempts SET finished_at = ?, outcome = 'remote-confirmed' WHERE job_id = ? AND number = ?
    `)
      .run(now(), row.id, row.attempts)
    try {
      await record({ row: find({ id: row.id }).row })
    } catch {
      database
        .prepare(`
        UPDATE publishing_jobs SET status = 'reconcile', diagnostic = 'Remote references are saved. Resolve Markdown access and retry recording.',
          claim = NULL, lease_until = NULL WHERE id = ? AND claim = ? AND status = 'recording'
      `)
        .run(row.id, row.claim)
    }
  } catch (error) {
    const failure = error instanceof PublishingFailure ? error : undefined
    const unknown = sending && (!failure || failure.kind === 'uncertain')
    const retryAt = Math.max(now() + 30_000 * row.attempts, failure?.retryAt ?? 0)
    const retry =
      !unknown &&
      failure?.kind === 'retryable' &&
      row.attempts < maxAttempts &&
      retryAt < row.expires_at
    const status = unknown
      ? 'reconcile'
      : retry
        ? 'ready'
        : receipts.length
          ? 'partial'
          : 'failed'
    const diagnostic =
      failure?.message ??
      (unknown
        ? 'The remote outcome is uncertain. Check the destination and reconcile.'
        : 'Preparation failed. Check the saved content, evidence, account and selected media.')
    runTransaction({
      database,
      run: () => {
        database
          .prepare(`
        UPDATE publishing_jobs SET status = ?, claim = NULL, lease_until = NULL, due_at = ?, diagnostic = ?
        WHERE id = ? AND claim = ?
      `)
          .run(status, retry ? retryAt : now(), diagnostic, row.id, row.claim)
        database
          .prepare(
            'UPDATE publishing_attempts SET finished_at = ?, outcome = ? WHERE job_id = ? AND number = ? AND finished_at IS NULL',
          )
          .run(now(), status, row.id, row.attempts)
      },
    })
  }
  return { processed: true, ...jobView({ row: find({ id: row.id }).row }) }
}
