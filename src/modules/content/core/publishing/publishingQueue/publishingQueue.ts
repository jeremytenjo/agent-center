import { randomUUID } from 'node:crypto'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { loadContent, mutateContent } from '../../content/contentIndex/contentIndex'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { publishingAccounts } from '../publishingAccounts/publishingAccounts'
import type { CredentialReader } from '../publishingCredentials/publishingCredentials'
import {
  PublishingFailure,
  type PublicationReceipt,
  type PreparedPublishingMedia,
  type PublishingAdapter,
  type PublishingPayload,
} from '../publishingAdapters/publishingAdapters'
import {
  publishingEditorialRevision,
  publishingMediaBytes,
  publishingPreview,
} from '../publishingPreview/publishingPreview'

export type PublishingStatus =
  | 'scheduled'
  | 'ready'
  | 'preparing'
  | 'publishing'
  | 'published'
  | 'draft'
  | 'partial'
  | 'failed'
  | 'reconcile'
  | 'recording'
  | 'cancelled'
  | 'missed'
  | 'updating'
  | 'removing'
  | 'removed'
type Job = {
  id: string
  project_id: string
  checkout: string
  content_id: string
  feature_id: string | null
  destination: string
  account_id: string | null
  fingerprint: string
  duplicate_key: string
  payload: string
  status: PublishingStatus
  created_at: number
  due_at: number
  expires_at: number
  claim: string | null
  lease_until: number | null
  attempts: number
  receipts: string
  prepared: string
  diagnostic: string | null
}
const leaseMs = 5 * 60_000
const lateWindow = 15 * 60_000
const maxAttempts = 3

export function publishingQueue(props: {
  project: ActivityProject
  adapters: Map<string, PublishingAdapter>
  readCredential?: CredentialReader
  now?: () => number
}) {
  const project = props.project
  const adapters = props.adapters
  const now = props.now ?? Date.now
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  const accounts = publishingAccounts({ project, readCredential: props.readCredential })
  const scope = [project.projectId, project.repositoryRoot] as const

  function jobView(props: { row: Job; details?: boolean }) {
    const payload = JSON.parse(props.row.payload) as PublishingPayload
    return {
      job: {
        id: props.row.id,
        projectId: props.row.project_id,
        featureId: props.row.feature_id,
        contentId: props.row.content_id,
        title: payload.title,
        fingerprint: props.row.fingerprint,
        destination: props.row.destination,
        accountId: props.row.account_id,
        status: props.row.status,
        scheduledAt: payload.scheduledAt,
        timeZone: payload.timeZone,
        dueAt: props.row.due_at,
        createdAt: props.row.created_at,
        attempts: props.row.attempts,
        diagnostic: props.row.diagnostic,
        parts: JSON.parse(props.row.receipts) as PublicationReceipt[],
        ...(props.details ? { payload } : {}),
      },
    }
  }

  function find(props: { id: string }) {
    const row = database
      .prepare(
        'SELECT * FROM publishing_jobs WHERE project_id = ? AND checkout = ? AND id = ?',
      )
      .get(...scope, props.id) as Job | undefined
    if (!row)
      contentError({ message: 'That publishing job is unavailable in this checkout.' })
    return { row }
  }

  function list(props: { contentId?: string } = {}) {
    const rows = database
      .prepare(`
      SELECT * FROM publishing_jobs WHERE project_id = ? AND checkout = ? AND (? IS NULL OR content_id = ?)
      ORDER BY CASE WHEN status IN ('scheduled','ready','preparing','publishing') THEN 0 ELSE 1 END,
        CASE WHEN status IN ('scheduled','ready','preparing','publishing') THEN due_at END,
        created_at DESC LIMIT 200
    `)
      .all(...scope, props.contentId ?? null, props.contentId ?? null) as Job[]
    return { jobs: rows.map((row) => jobView({ row }).job) }
  }

  function submit(props: {
    preview: Awaited<ReturnType<typeof publishingPreview>>['preview']
    receipt?: PublicationReceipt
    replaces?: string
  }) {
    const { payload, fingerprint, duplicateKey } = props.preview
    const due = payload.scheduledAt ? Date.parse(payload.scheduledAt) : now()
    const id = randomUUID()
    const { result } = runTransaction({
      database,
      run: () => {
        if (props.replaces) {
          const { row } = find({ id: props.replaces })
          const prior = JSON.parse(row.payload) as PublishingPayload
          if (
            !payload.scheduledAt ||
            row.duplicate_key !== duplicateKey ||
            prior.revision !== payload.revision ||
            row.content_id !== payload.contentId ||
            row.account_id !== payload.accountId
          )
            contentError({
              message:
                'The earlier payload changed. Cancel the pending job and review a new preview in the editor.',
            })
          const cancelled = database
            .prepare(`
          UPDATE publishing_jobs SET status = 'cancelled', diagnostic = 'Replaced by a newly authorized schedule.'
          WHERE id = ? AND status IN ('scheduled','missed','ready') AND claim IS NULL AND receipts = '[]'
        `)
            .run(row.id)
          if (!cancelled.changes)
            contentError({
              message:
                'This job is already active or finished and cannot be rescheduled.',
            })
        }
        const existing = database
          .prepare(
            "SELECT id, status FROM publishing_jobs WHERE duplicate_key = ? AND status NOT IN ('cancelled','removed')",
          )
          .get(duplicateKey)
        if (existing)
          contentError({
            message:
              'This payload already has a publication record or pending job. Inspect its history before trying again.',
          })
        database
          .prepare(`
        INSERT INTO publishing_jobs(id, project_id, checkout, content_id, feature_id, destination, account_id,
          fingerprint, duplicate_key, payload, status, created_at, due_at, expires_at, receipts)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
          .run(
            id,
            ...scope,
            payload.contentId,
            payload.featureId ?? null,
            payload.destination,
            payload.accountId ?? null,
            fingerprint,
            duplicateKey,
            JSON.stringify(payload),
            props.receipt ? 'recording' : payload.scheduledAt ? 'scheduled' : 'ready',
            now(),
            due,
            due + lateWindow,
            JSON.stringify(props.receipt ? [props.receipt] : []),
          )
        return jobView({ row: find({ id }).row })
      },
    })
    return result
  }

  function expire() {
    const current = now()
    database
      .prepare(`
      UPDATE publishing_jobs SET prepared = '[]' WHERE project_id = ? AND checkout = ?
        AND prepared != '[]' AND status IN ('published','draft','cancelled','missed')
    `)
      .run(...scope)
    database
      .prepare(`
      UPDATE publishing_attempts SET outcome = 'worker-interrupted', finished_at = ?
      WHERE finished_at IS NULL AND job_id IN (
        SELECT id FROM publishing_jobs WHERE project_id = ? AND checkout = ? AND lease_until <= ?
      )
    `)
      .run(current, ...scope, current)
    database
      .prepare(`
      UPDATE publishing_jobs SET
        status = CASE WHEN json_extract(receipts, '$[0].draft') = 1 THEN 'draft' ELSE 'published' END,
        diagnostic = 'A remote edit or deletion was interrupted. Check the destination, then try again: both actions are safe to repeat.',
        claim = NULL, lease_until = NULL
      WHERE project_id = ? AND checkout = ? AND status IN ('updating','removing') AND lease_until <= ?
    `)
      .run(...scope, current)
    database
      .prepare(`
      UPDATE publishing_jobs SET status = CASE
        WHEN status = 'publishing' THEN 'reconcile'
        WHEN status = 'preparing' AND attempts >= ? AND receipts != '[]' THEN 'partial'
        WHEN status = 'preparing' AND attempts >= ? THEN 'failed'
        WHEN status = 'preparing' THEN 'ready' ELSE status END,
        diagnostic = CASE WHEN status = 'publishing' THEN 'The worker stopped during a possible remote write. Verify the destination before proceeding.'
          WHEN status = 'preparing' THEN 'Preparation was interrupted.' ELSE diagnostic END,
        claim = NULL, lease_until = NULL
      WHERE project_id = ? AND checkout = ? AND lease_until <= ?
    `)
      .run(maxAttempts, maxAttempts, ...scope, current)
    database
      .prepare(`
      UPDATE publishing_jobs SET status = CASE WHEN receipts != '[]' THEN 'partial' ELSE 'missed' END,
        diagnostic = 'The approved 15-minute execution window elapsed. Review and authorize a new time.'
      WHERE project_id = ? AND checkout = ? AND status IN ('scheduled','ready') AND expires_at <= ?
    `)
      .run(...scope, current)
  }

  function claim() {
    return runTransaction({
      database,
      run: () => {
        expire()
        const claim = randomUUID()
        const row = database
          .prepare(`
        UPDATE publishing_jobs SET claim = ?, lease_until = ?,
          status = CASE WHEN status = 'recording' THEN status ELSE 'preparing' END,
          attempts = attempts + CASE WHEN status = 'recording' THEN 0 ELSE 1 END
        WHERE id = (SELECT id FROM publishing_jobs
          WHERE project_id = ? AND checkout = ? AND claim IS NULL AND due_at <= ?
            AND status IN ('ready','scheduled','recording') ORDER BY due_at LIMIT 1)
        RETURNING *
      `)
          .get(claim, now() + leaseMs, ...scope, now()) as Job | undefined
        if (row && row.status !== 'recording')
          database
            .prepare(
              'INSERT INTO publishing_attempts(job_id, number, started_at) VALUES (?, ?, ?)',
            )
            .run(row.id, row.attempts, now())
        return { row }
      },
    }).result
  }

  async function record(props: { row: Job }) {
    const receipts = JSON.parse(props.row.receipts) as PublicationReceipt[]
    const primary = receipts[0]
    const { entry } = await loadContent({ project, id: props.row.content_id })
    const publications = entry.metadata.publications
    const previous = publications.find((item) => item.id === props.row.id)
    const status = primary.draft ? 'draft' : 'published'
    if (!entry.token)
      contentError({ message: 'The repository content has no current revision token.' })
    if (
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

  async function process() {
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

  function cancel(props: { id: string }) {
    find(props)
    const updated = database
      .prepare(`
      UPDATE publishing_jobs SET status = 'cancelled', claim = NULL, lease_until = NULL
      WHERE id = ? AND receipts = '[]' AND status IN ('ready','scheduled','preparing','missed','failed')
    `)
      .run(props.id)
    if (!updated.changes)
      contentError({
        message:
          'This job may have submitted content or already has a publication record.',
      })
    return jobView({ row: find(props).row })
  }

  function recover(props: { id: string }) {
    const { row } = find(props)
    const payload = JSON.parse(row.payload) as PublishingPayload
    const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
    if (
      row.status === 'reconcile' &&
      receipts.length >= (row.account_id ? payload.text.length : 1)
    ) {
      database
        .prepare(
          "UPDATE publishing_jobs SET status = 'recording', due_at = ? WHERE id = ? AND status = 'reconcile'",
        )
        .run(now(), row.id)
    } else if (row.status === 'partial' && row.account_id) {
      database
        .prepare(`
        UPDATE publishing_jobs SET status = 'ready', due_at = ?, expires_at = ?
        WHERE id = ? AND status = 'partial'
      `)
        .run(now(), now() + lateWindow, row.id)
    } else
      contentError({
        message:
          'Only confirmed remote results or a known partial publication can be recovered.',
      })
    return jobView({ row: find(props).row })
  }

  function reconcile(props: { id: string; receipt: PublicationReceipt }) {
    const { row } = find(props)
    const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
    const payload = JSON.parse(row.payload) as PublishingPayload
    if (
      row.status !== 'reconcile' ||
      !row.account_id ||
      receipts.length >= payload.text.length
    )
      contentError({
        message: 'This job is not awaiting confirmation of a remote result.',
      })
    if (
      receipts.some(
        (item) =>
          (item.id && item.id === props.receipt.id) ||
          (item.url && item.url === props.receipt.url),
      )
    )
      contentError({
        message: 'That publication reference was already recorded for another segment.',
      })
    receipts.push(props.receipt)
    const complete = receipts.length === payload.text.length
    const updated = database
      .prepare(`
      UPDATE publishing_jobs SET status = ?, receipts = ?, due_at = ?, diagnostic = ?
      WHERE id = ? AND status = 'reconcile' AND receipts = ?
    `)
      .run(
        complete ? 'recording' : 'partial',
        JSON.stringify(receipts),
        now(),
        complete
          ? null
          : 'Remote segment recorded. Review before continuing the remaining thread.',
        row.id,
        row.receipts,
      )
    if (!updated.changes)
      contentError({
        message: 'This job changed during reconciliation. Reload its details.',
      })
    return jobView({ row: find(props).row })
  }

  async function verify(props: { id: string }) {
    const { row } = find(props)
    const adapter = adapters.get(row.destination)
    const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
    if (
      !adapter?.verify ||
      !row.account_id ||
      !['published', 'draft'].includes(row.status) ||
      !receipts.length
    )
      contentError({
        message: 'Independent verification is unavailable for this publication.',
      })
    const { account, token } = await accounts.credentials({
      id: row.account_id,
      project,
      adapter,
    })
    const payload = JSON.parse(row.payload) as PublishingPayload
    const checks = await Promise.all(
      receipts.map((receipt) => adapter.verify!({ account, token, receipt, payload })),
    )
    const verified = checks.every((item) => item.verified)
    if (verified && receipts.some((item) => item.verification !== 'verified'))
      database
        .prepare(`
        UPDATE publishing_jobs SET status = 'recording', receipts = ?, due_at = ?
        WHERE id = ? AND status = ? AND receipts = ?
      `)
        .run(
          JSON.stringify(receipts.map((item) => ({ ...item, verification: 'verified' }))),
          now(),
          row.id,
          row.status,
          row.receipts,
        )
    return { verified, ...jobView({ row: find(props).row }) }
  }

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

  return {
    list,
    submit,
    process,
    cancel,
    recover,
    reconcile,
    verify,
    update,
    remove,
    details: (props: { id: string }) => jobView({ row: find(props).row, details: true }),
  }
}
