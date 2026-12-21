import { randomUUID } from 'node:crypto'
import type { ActivityProject } from '../../../../../../core/activity/projectActivity/projectActivity'
import { loadContent, mutateContent } from '../../../content/contentIndex/contentIndex'
import { contentError } from '../../../content/contentRepository/utils/contentFiles'
import type { getDatabase } from '../../../../../../core/database/databaseConnection/databaseConnection'
import type { publishingAccounts } from '../../publishingAccounts/publishingAccounts'
import {
  PublishingFailure,
  type PublicationReceipt,
  type PublishingAdapter,
  type PublishingPayload,
} from '../../publishingAdapters/publishingAdapters'
import type { publishingPreview } from '../../publishingPreview/publishingPreview'
import { jobView, leaseMs, type Job } from '../publishingJob/publishingJob'

export function createPublicationEdits(props: {
  project: ActivityProject
  adapters: Map<string, PublishingAdapter>
  database: ReturnType<typeof getDatabase>['database']
  accounts: ReturnType<typeof publishingAccounts>
  now: () => number
  find: (props: { id: string }) => { row: Job }
  record: (props: { row: Job }) => Promise<void>
}) {
  const { project, adapters, database, accounts, now, find, record } = props

  function lock(props: { row: Job; status: 'updating' | 'removing' }) {
    const claim = randomUUID()
    const locked = database
      .prepare(`
      UPDATE publishing_jobs SET status = ?, claim = ?, lease_until = ?
      WHERE id = ? AND status IN ('published','draft') AND claim IS NULL AND receipts = ?
    `)
      .run(props.status, claim, now() + leaseMs, props.row.id, props.row.receipts)
    if (!locked.changes)
      contentError({ message: 'This publication changed. Reload its details.' })
    return { claim }
  }

  function unlock(props: { row: Job; claim: string; diagnostic: string }) {
    database
      .prepare(`
      UPDATE publishing_jobs SET status = ?, claim = NULL, lease_until = NULL, diagnostic = ?
      WHERE id = ? AND claim = ?
    `)
      .run(props.row.status, props.diagnostic, props.row.id, props.claim)
  }

  async function withdraw(props: { row: Job }) {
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

  async function remove(props: { id: string }) {
    const { row } = find(props)
    const adapter = adapters.get(row.destination)
    if (!adapter?.remove || !row.account_id)
      contentError({ message: 'Remote deletion is unavailable for this publication.' })
    if (row.status !== 'removed') {
      if (!['published', 'draft'].includes(row.status))
        contentError({
          message: 'Only a published or remote draft publication can be deleted.',
        })
      const { claim } = lock({ row, status: 'removing' })
      const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
      try {
        const { account, token } = await accounts.credentials({
          id: row.account_id,
          adapter,
          project,
        })
        const payload = JSON.parse(row.payload) as PublishingPayload
        // Replies first, so a thread never points at a deleted parent.
        await [...receipts.keys()].reverse().reduce(async (prior, index) => {
          await prior
          if (receipts[index].removedAt) return
          await adapter.remove!({ account, token, receipt: receipts[index], payload })
          receipts[index] = {
            ...receipts[index],
            removedAt: new Date(now()).toISOString(),
          }
          if (
            !database
              .prepare(
                'UPDATE publishing_jobs SET receipts = ?, lease_until = ? WHERE id = ? AND claim = ?',
              )
              .run(JSON.stringify(receipts), now() + leaseMs, row.id, claim).changes
          )
            throw new PublishingFailure(
              'uncertain',
              'The deletion lost its claim. Check the destination and try again.',
            )
        }, Promise.resolve())
      } catch (error) {
        const removed = receipts.filter((item) => item.removedAt).length
        unlock({
          row: { ...row, receipts: JSON.stringify(receipts) },
          claim,
          diagnostic:
            (error instanceof PublishingFailure
              ? error.message
              : 'Remote deletion failed.') +
            (removed
              ? ` ${removed} of ${receipts.length} parts were deleted. Deleting again continues with the rest.`
              : ''),
        })
        throw error
      }
      database
        .prepare(`
        UPDATE publishing_jobs SET status = 'removed', claim = NULL, lease_until = NULL, diagnostic = NULL
        WHERE id = ? AND claim = ?
      `)
        .run(row.id, claim)
    }
    try {
      await withdraw({ row: find(props).row })
    } catch {
      database
        .prepare('UPDATE publishing_jobs SET diagnostic = ? WHERE id = ?')
        .run(
          'The remote publication is deleted. Restore access to the Markdown and delete again to mark it withdrawn.',
          row.id,
        )
    }
    return jobView({ row: find(props).row })
  }

  async function update(props: {
    id: string
    preview: Awaited<ReturnType<typeof publishingPreview>>['preview']
  }) {
    const { row } = find(props)
    const adapter = adapters.get(row.destination)
    const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
    const { payload, fingerprint, duplicateKey } = props.preview
    if (!adapter?.update || !row.account_id)
      contentError({ message: 'Remote editing is unavailable for this publication.' })
    if (!['published', 'draft'].includes(row.status) || receipts.length !== 1)
      contentError({
        message: 'Only a single published or remote draft publication can be edited.',
      })
    if (
      payload.destination !== row.destination ||
      payload.accountId !== row.account_id ||
      payload.contentId !== row.content_id ||
      payload.scheduledAt ||
      payload.adapterVersion !== adapter.version
    )
      contentError({
        message:
          'An edit must use the same entry, destination and account, without a schedule.',
      })
    if (fingerprint === row.fingerprint)
      contentError({ message: 'The approved edit matches the published version.' })
    const { claim } = lock({ row, status: 'updating' })
    try {
      const { account, token } = await accounts.credentials({
        id: row.account_id,
        adapter,
        project,
      })
      const { receipt } = await adapter.update({
        account,
        token,
        receipt: receipts[0],
        payload,
        previous: JSON.parse(row.payload) as PublishingPayload,
      })
      database
        .prepare(`
        UPDATE publishing_jobs SET payload = ?, fingerprint = ?, duplicate_key = ?, receipts = ?,
          status = 'recording', lease_until = ?, diagnostic = NULL
        WHERE id = ? AND claim = ?
      `)
        .run(
          JSON.stringify(payload),
          fingerprint,
          duplicateKey,
          JSON.stringify([receipt]),
          now() + leaseMs,
          row.id,
          claim,
        )
    } catch (error) {
      unlock({
        row,
        claim,
        diagnostic:
          (error instanceof PublishingFailure ? error.message : 'Remote edit failed.') +
          ' The published version may or may not have changed. Check the destination; editing again is safe.',
      })
      throw error
    }
    try {
      await record({ row: find(props).row })
    } catch {
      database
        .prepare(`
        UPDATE publishing_jobs SET status = 'reconcile', diagnostic = 'The edit is live. Resolve Markdown access and retry recording.',
          claim = NULL, lease_until = NULL WHERE id = ? AND claim = ? AND status = 'recording'
      `)
        .run(row.id, claim)
    }
    return jobView({ row: find(props).row })
  }

  return { remove, update }
}
