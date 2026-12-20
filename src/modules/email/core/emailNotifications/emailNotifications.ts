import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { z } from 'zod'

import type { EmailAccount, EmailThreadSummary } from '../../../../schemas/email.schema'
import { withLocalStoreLock } from '../../../../core/agents/notifications/notifications'
import { writeEmailSyncStatus } from '../emailSyncStatus/emailSyncStatus'
import { listEmailAccounts } from '../emailAccounts/emailAccounts'
import { listEmailThreads } from '../emailOperations/emailOperations'

export const EMAIL_NOTIFICATION_SOURCE = '__email__'

const STORE_SCHEMA_VERSION = 1
const STORE_LIMIT = 200
const THREADS_PER_ACCOUNT = 15

export const emailNotificationSchema = z
  .object({
    id: z.string().min(1).max(200),
    kind: z.literal('email'),
    featureId: z.string().max(80),
    title: z.string().min(1).max(200),
    body: z.string().max(2000).optional(),
    dedupeKey: z.string().min(1).max(500),
    createdAt: z.string(),
    archivedAt: z.string().optional(),
    readAt: z.string().optional(),
    emailAccountId: z.string().min(1).max(120),
    emailAccountLabel: z.string().min(1).max(200),
    emailThreadId: z.string().min(1).max(200),
  })
  .strict()

const emailNotificationStoreSchema = z
  .object({
    schemaVersion: z.literal(STORE_SCHEMA_VERSION),
    notifications: z.array(emailNotificationSchema),
  })
  .strict()

export type EmailNotification = z.infer<typeof emailNotificationSchema>

type EmailNotificationStore = z.infer<typeof emailNotificationStoreSchema>

const storeFile = (props: { root: string }): string =>
  join(props.root, '.agent-center', 'email-notifications.json')

const byNewest = (left: EmailNotification, right: EmailNotification): number =>
  right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id)

function formatSenderName(props: { from: string }): string {
  const raw = props.from.trim()
  if (!raw) return ''
  const match = /^"?([^"<]+?)"?\s*<[^>]+>$/.exec(raw)
  if (match?.[1]?.trim()) return match[1].trim()
  return raw.replace(/^<|>$/g, '').trim()
}

function parseThreadIsoDate(props: { date: string; fallback: string }): string {
  const parsed = Date.parse(props.date)
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString()
  return props.fallback
}

function buildEmailNotification(props: {
  account: EmailAccount
  thread: EmailThreadSummary
  existing?: EmailNotification
  now: string
}): EmailNotification {
  const id = `email:${props.account.id}:${props.thread.id}`
  const title = (props.thread.subject.trim() || '(no subject)').slice(0, 200)
  const sender = formatSenderName({ from: props.thread.from })
  const snippet = props.thread.snippet.trim()
  const bodyText =
    sender && snippet ? `${sender} — ${snippet}` : sender || snippet || undefined
  const createdAt = parseThreadIsoDate({
    date: props.thread.date,
    fallback: props.existing?.createdAt ?? props.now,
  })
  return {
    id,
    kind: 'email',
    featureId: '',
    title,
    ...(bodyText ? { body: bodyText.slice(0, 2000) } : {}),
    dedupeKey: id,
    createdAt,
    ...(props.existing?.archivedAt ? { archivedAt: props.existing.archivedAt } : {}),
    ...(props.existing?.readAt ? { readAt: props.existing.readAt } : {}),
    emailAccountId: props.account.id,
    emailAccountLabel: (props.account.email || props.account.label).slice(0, 200),
    emailThreadId: props.thread.id,
  }
}

async function readStore(props: { root: string }): Promise<EmailNotificationStore> {
  try {
    const raw = await readFile(storeFile({ root: props.root }), 'utf8')
    const parsed = emailNotificationStoreSchema.safeParse(JSON.parse(raw) as unknown)
    if (parsed.success) return parsed.data
  } catch {
    // Missing or unreadable store starts empty.
  }
  return { schemaVersion: STORE_SCHEMA_VERSION, notifications: [] }
}

async function writeStore(props: {
  root: string
  store: EmailNotificationStore
}): Promise<void> {
  const file = storeFile({ root: props.root })
  await mkdir(join(props.root, '.agent-center'), { recursive: true })
  const trimmed: EmailNotificationStore = {
    schemaVersion: STORE_SCHEMA_VERSION,
    notifications: [...props.store.notifications].sort(byNewest).slice(0, STORE_LIMIT),
  }
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, JSON.stringify(trimmed, null, 2), 'utf8')
  await rename(temp, file)
}

export function mergeEmailThreadNotifications(props: {
  existing: EmailNotification[]
  accounts: EmailAccount[]
  syncedByAccount: Map<string, EmailThreadSummary[]>
  now?: string
}): { notifications: EmailNotification[] } {
  const now = props.now ?? new Date().toISOString()
  const accountMap = new Map(props.accounts.map((account) => [account.id, account]))
  const byId = new Map(props.existing.map((item) => [item.id, item]))
  const activeUnreadIdsByAccount = new Map<string, Set<string>>()

  props.syncedByAccount.forEach((threads, accountId) => {
    const account = accountMap.get(accountId)
    if (!account) return
    const unreadIds = new Set<string>()
    threads.forEach((thread) => {
      if (!thread.unread) return
      const id = `email:${account.id}:${thread.id}`
      unreadIds.add(id)
      byId.set(
        id,
        buildEmailNotification({
          account,
          thread,
          existing: byId.get(id),
          now,
        }),
      )
    })
    activeUnreadIdsByAccount.set(accountId, unreadIds)
  })

  // Auto-archive notifications for threads that are no longer unread on a synced account,
  // or whose account was disconnected.
  const notifications: EmailNotification[] = []
  byId.forEach((item) => {
    if (!accountMap.has(item.emailAccountId)) {
      notifications.push(item.archivedAt ? item : { ...item, archivedAt: now })
      return
    }
    const syncedUnread = activeUnreadIdsByAccount.get(item.emailAccountId)
    if (syncedUnread && !syncedUnread.has(item.id) && !item.archivedAt) {
      notifications.push({ ...item, archivedAt: now })
      return
    }
    notifications.push(item)
  })

  return { notifications: notifications.sort(byNewest).slice(0, STORE_LIMIT) }
}

export async function syncEmailNotifications(props: { root: string }): Promise<{
  notifications: EmailNotification[]
  errors: { accountLabel: string; message: string }[]
}> {
  const { accounts } = await listEmailAccounts({ root: props.root })
  const store = await readStore({ root: props.root })
  if (accounts.length === 0) {
    if (store.notifications.some((item) => !item.archivedAt)) {
      const merged = mergeEmailThreadNotifications({
        existing: store.notifications,
        accounts: [],
        syncedByAccount: new Map(),
      })
      await writeStore({
        root: props.root,
        store: {
          schemaVersion: STORE_SCHEMA_VERSION,
          notifications: merged.notifications,
        },
      })
      return { notifications: merged.notifications, errors: [] }
    }
    return { notifications: store.notifications, errors: [] }
  }

  const syncedByAccount = new Map<string, EmailThreadSummary[]>()
  const errors: { accountLabel: string; message: string }[] = []
  const accountErrors = new Map<string, string>()

  await Promise.all(
    accounts.map(async (account) => {
      try {
        const { threads } = await listEmailThreads({
          root: props.root,
          accountId: account.id,
          folder: 'inbox',
          query: 'is:unread',
          maxResults: THREADS_PER_ACCOUNT,
        })
        syncedByAccount.set(account.id, threads)
      } catch (error: unknown) {
        accountErrors.set(
          account.id,
          error instanceof Error ? error.message : String(error),
        )
        errors.push({
          accountLabel: account.email || account.label,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }),
  )

  return withLocalStoreLock({
    root: props.root,
    name: 'email-notifications',
    run: async () => {
      const current = await readStore({ root: props.root })
      const merged = mergeEmailThreadNotifications({
        existing: current.notifications,
        accounts,
        syncedByAccount,
      })
      await writeStore({
        root: props.root,
        store: {
          schemaVersion: STORE_SCHEMA_VERSION,
          notifications: merged.notifications,
        },
      })
      await writeEmailSyncStatus({
        root: props.root,
        status: {
          checkedAt: new Date().toISOString(),
          accounts: accounts.map((account) => ({
            id: account.id,
            ...(accountErrors.has(account.id)
              ? { error: accountErrors.get(account.id)?.slice(0, 1000) }
              : {}),
          })),
        },
      }).catch(() => undefined)
      return { notifications: merged.notifications, errors }
    },
  })
}

export async function listEmailNotifications(props: {
  root: string
  includeArchived: boolean
}): Promise<{ notifications: EmailNotification[] }> {
  const store = await readStore({ root: props.root })
  const notifications = props.includeArchived
    ? store.notifications
    : store.notifications.filter((item) => !item.archivedAt)
  return { notifications: [...notifications].sort(byNewest) }
}

export async function setEmailNotificationsArchived(props: {
  root: string
  ids?: string[]
  archived: boolean
}): Promise<{ updated: number }> {
  return withLocalStoreLock({
    root: props.root,
    name: 'email-notifications',
    run: async () => {
      const store = await readStore({ root: props.root })
      const idSet = props.ids ? new Set(props.ids) : null
      const now = new Date().toISOString()
      let updated = 0
      const next = store.notifications.map((item) => {
        if (idSet && !idSet.has(item.id)) return item
        if (props.archived && !item.archivedAt) {
          updated += 1
          return { ...item, archivedAt: now }
        }
        if (!props.archived && item.archivedAt) {
          updated += 1
          const { archivedAt: _removed, ...rest } = item
          return rest
        }
        return item
      })
      if (updated > 0) {
        await writeStore({
          root: props.root,
          store: { schemaVersion: STORE_SCHEMA_VERSION, notifications: next },
        })
      }
      return { updated }
    },
  })
}

/** Marks inbox entries read without touching the Gmail thread or archiving them. */
export async function setEmailNotificationsRead(props: {
  root: string
  ids?: string[]
}): Promise<{ updated: number }> {
  return withLocalStoreLock({
    root: props.root,
    name: 'email-notifications',
    run: async () => {
      const store = await readStore({ root: props.root })
      const idSet = props.ids ? new Set(props.ids) : null
      const now = new Date().toISOString()
      let updated = 0
      const next = store.notifications.map((item) => {
        if (idSet && !idSet.has(item.id)) return item
        if (item.readAt) return item
        updated += 1
        return { ...item, readAt: now }
      })
      if (updated > 0) {
        await writeStore({
          root: props.root,
          store: { schemaVersion: STORE_SCHEMA_VERSION, notifications: next },
        })
      }
      return { updated }
    },
  })
}
