import { notificationIdForKey } from './notificationId/notificationId'
import { projectDataDirectory } from '../../storage/projectDataDirectory/projectDataDirectory'
import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { z } from 'zod'

import { featureIdSchema } from '../../../schemas/ids'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { discoverFeatures } from '../../features/discoverFeatures/discoverFeatures'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { readFeatureAgents } from '../featureAgents/featureAgentStore/featureAgentStore'
import {
  createAgentConversationSummaryReader,
  getAgentConversation,
} from '../agentConversations/agentConversations'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'

export const PERSONAL_NOTIFICATION_SOURCE = '__personal__'

/**
 * Notifications are repository-local execution state. They live next to the
 * other machine-local Agent Center files (`.agent-center/`) so they survive
 * a dev server restart without being committed or duplicated into a feature
 * plan.
 */
const storeSchemaVersion = 1
const storeLimit = 500
const lockTimeoutMs = 30_000
const lockRetryMs = 25
const lockAttempts = 400

export const notificationKindSchema = z.enum([
  'agent-activity',
  'merge-review',
  'conversation-activity',
  'attention',
])

export const agentNotificationSchema = z
  .object({
    id: z.string().min(1).max(80),
    kind: notificationKindSchema,
    featureId: z.string().max(80),
    agentId: z.string().min(1).max(64).optional(),
    conversationId: z.string().min(1).max(120).optional(),
    isPersonal: z.boolean().optional(),
    title: z.string().min(1).max(200),
    body: z.string().max(2000).optional(),
    dedupeKey: z.string().min(1).max(500),
    createdAt: z.string(),
    archivedAt: z.string().optional(),
    readAt: z.string().optional(),
    reviewId: z.string().min(1).max(80).optional(),
  })
  .strict()

const notificationStoreSchema = z
  .object({
    schemaVersion: z.literal(storeSchemaVersion),
    notifications: z.array(agentNotificationSchema),
  })
  .strict()

export type NotificationKind = z.infer<typeof notificationKindSchema>
export type AgentNotification = z.infer<typeof agentNotificationSchema>
export type NotificationStore = z.infer<typeof notificationStoreSchema>

export const notificationScopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('global') }).strict(),
  z.object({ kind: z.literal('feature'), featureId: featureIdSchema }).strict(),
  z
    .object({
      kind: z.literal('agent'),
      featureId: featureIdSchema,
      agentId: z.string().min(1).max(64),
    })
    .strict(),
])

export type NotificationScope = z.infer<typeof notificationScopeSchema>

export type NewNotification = {
  id?: string
  kind: NotificationKind
  featureId: string
  agentId?: string
  conversationId?: string
  isPersonal?: boolean
  title: string
  body?: string
  dedupeKey: string
  reviewId?: string
}

export type NotificationListView = {
  scope: NotificationScope
  notifications: AgentNotification[]
  unreadCount: number
  archivedCount: number
}

const localDirectory = (props: { root: string }): string =>
  projectDataDirectory({ root: props.root })
const storeFile = (props: { root: string }): string =>
  join(localDirectory(props), 'notifications.json')

const emptyStore = (): NotificationStore => ({
  schemaVersion: storeSchemaVersion,
  notifications: [],
})

const delay = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

async function acquireLock(props: { lockFile: string }): Promise<() => Promise<void>> {
  for (let attempt = 0; attempt < lockAttempts; attempt += 1) {
    try {
      const handle = await open(props.lockFile, 'wx')
      await handle.writeFile(
        JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }),
        'utf8',
      )
      await handle.close()
      return async () => {
        await unlink(props.lockFile).catch(() => undefined)
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const info = await stat(props.lockFile).catch(() => null)
      if (info && Date.now() - info.mtimeMs > lockTimeoutMs) {
        await unlink(props.lockFile).catch(() => undefined)
        continue
      }
      await delay(lockRetryMs)
    }
  }
  throw new AgentCenterError({
    code: ERROR_CODES.conflict,
    message: 'Timed out waiting for the notification state lock.',
    details: { lockFile: props.lockFile },
  })
}

/**
 * Serialize app-local reads and writes (notifications and merge reviews) so a
 * repeated sidebar refresh or two open tabs cannot duplicate a record.
 */
export async function withLocalStoreLock<T>(props: {
  root: string
  name: string
  run: () => Promise<T>
}): Promise<T> {
  const directory = localDirectory({ root: props.root })
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const release = await acquireLock({ lockFile: join(directory, `${props.name}.lock`) })
  try {
    return await props.run()
  } finally {
    await release()
  }
}

export async function readNotificationStore(props: {
  root: string
}): Promise<NotificationStore> {
  const file = storeFile({ root: props.root })
  const raw = await readFile(file, 'utf8').catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  })
  if (raw === null) return emptyStore()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Notifications at ${file} are not valid JSON. Fix or remove .agent-center/notifications.json before retrying.`,
      details: { file, cause: (error as Error).message },
    })
  }
  const result = notificationStoreSchema.safeParse(parsed)
  if (!result.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Notifications at ${file} are invalid: ${result.error.issues
        .slice(0, 8)
        .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
        .join('; ')}`,
      details: { file },
    })
  }
  return result.data
}

async function writeStore(props: {
  root: string
  store: NotificationStore
}): Promise<void> {
  const directory = localDirectory({ root: props.root })
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const target = storeFile({ root: props.root })
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(
    temporary,
    `${JSON.stringify(notificationStoreSchema.parse(props.store), null, 2)}\n`,
    { mode: 0o600 },
  )
  await rename(temporary, target)
}

export { notificationIdForKey }

const matchesScope = (props: {
  notification: AgentNotification
  scope: NotificationScope
}): boolean => {
  if (props.scope.kind === 'global') return true
  if (props.notification.featureId !== props.scope.featureId) return false
  if (props.scope.kind === 'feature') return true
  return props.notification.agentId === props.scope.agentId
}

const byNewest = (left: AgentNotification, right: AgentNotification): number =>
  right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id)

/**
 * A notification is deduplicated by its stable key. Re-running a sync keeps the
 * first record (and its archive state); a genuinely new activity timestamp or
 * verified revision set produces a new key and therefore a new notification.
 */
export async function upsertNotifications(props: {
  root: string
  notifications: NewNotification[]
  now?: string
  /**
   * Entries the person has already seen in chat. Matching inbox records,
   * including ones this call creates, are marked read.
   */
  isRead?: (notification: AgentNotification) => boolean
}): Promise<{ created: AgentNotification[]; store: NotificationStore }> {
  const now = props.now ?? new Date().toISOString()
  return withLocalStoreLock({
    root: props.root,
    name: 'notifications',
    run: async () => {
      const store = await readNotificationStore({ root: props.root })
      const byKey = new Map(
        store.notifications.map((notification) => [notification.dedupeKey, notification]),
      )
      const created: AgentNotification[] = []
      props.notifications.forEach((candidate) => {
        const existing = byKey.get(candidate.dedupeKey)
        if (existing) {
          // Keep the user's archive choice and creation time; refresh the copy so
          // a retitled feature or agent does not leave a stale label behind.
          const refreshed: AgentNotification = {
            ...existing,
            title: candidate.title,
            ...(candidate.body ? { body: candidate.body } : {}),
            ...(candidate.agentId ? { agentId: candidate.agentId } : {}),
            ...(candidate.conversationId
              ? { conversationId: candidate.conversationId }
              : {}),
            ...(candidate.isPersonal ? { isPersonal: true } : {}),
            ...(candidate.reviewId ? { reviewId: candidate.reviewId } : {}),
          }
          byKey.set(candidate.dedupeKey, refreshed)
          return
        }
        const notification = agentNotificationSchema.parse({
          id: candidate.id ?? notificationIdForKey({ dedupeKey: candidate.dedupeKey }),
          kind: candidate.kind,
          featureId: candidate.featureId,
          ...(candidate.agentId ? { agentId: candidate.agentId } : {}),
          ...(candidate.conversationId
            ? { conversationId: candidate.conversationId }
            : {}),
          ...(candidate.isPersonal ? { isPersonal: true } : {}),
          title: candidate.title,
          ...(candidate.body ? { body: candidate.body } : {}),
          dedupeKey: candidate.dedupeKey,
          createdAt: now,
          ...(candidate.reviewId ? { reviewId: candidate.reviewId } : {}),
        })
        byKey.set(candidate.dedupeKey, notification)
        created.push(notification)
      })
      const isRead = props.isRead
      const merged = [...byKey.values()].map((notification) =>
        isRead && !notification.readAt && !notification.archivedAt && isRead(notification)
          ? { ...notification, readAt: now }
          : notification,
      )
      const readIds = new Set(
        merged.filter((notification) => notification.readAt).map((item) => item.id),
      )
      created.forEach((notification, index) => {
        if (readIds.has(notification.id))
          created[index] = { ...notification, readAt: now }
      })
      const notifications = prune({ notifications: merged })
      const next = {
        schemaVersion: storeSchemaVersion,
        notifications,
      } satisfies NotificationStore
      await writeStore({ root: props.root, store: next })
      return { created, store: next }
    },
  })
}

const prune = (props: { notifications: AgentNotification[] }): AgentNotification[] => {
  if (props.notifications.length <= storeLimit) return props.notifications
  const archived = props.notifications
    .filter((notification) => notification.archivedAt)
    .sort(byNewest)
  const active = props.notifications
    .filter((notification) => !notification.archivedAt)
    .sort(byNewest)
  return [...active, ...archived].slice(0, storeLimit)
}

export async function listNotifications(props: {
  root: string
  scope: NotificationScope
  includeArchived?: boolean
}): Promise<NotificationListView> {
  const store = await readNotificationStore({ root: props.root })
  const inScope = store.notifications.filter((notification) =>
    matchesScope({ notification, scope: props.scope }),
  )
  const active = inScope.filter((notification) => !notification.archivedAt).sort(byNewest)
  const archived = inScope
    .filter((notification) => notification.archivedAt)
    .sort(byNewest)
  return {
    scope: props.scope,
    notifications: props.includeArchived ? [...active, ...archived] : active,
    unreadCount: active.filter((notification) => !notification.readAt).length,
    archivedCount: archived.length,
  }
}

/** Archive or restore only records that belong to the visible scope. */
export async function setNotificationsArchived(props: {
  root: string
  scope: NotificationScope
  ids?: string[]
  archived: boolean
  includeArchived?: boolean
  now?: string
}): Promise<NotificationListView> {
  const now = props.now ?? new Date().toISOString()
  const ids = props.ids ? new Set(props.ids) : null
  await withLocalStoreLock({
    root: props.root,
    name: 'notifications',
    run: async () => {
      const store = await readNotificationStore({ root: props.root })
      const notifications = store.notifications.map((notification) => {
        if (!matchesScope({ notification, scope: props.scope })) return notification
        if (ids && !ids.has(notification.id)) return notification
        if (props.archived) {
          if (notification.archivedAt) return notification
          return { ...notification, archivedAt: now }
        }
        if (!notification.archivedAt) return notification
        const { archivedAt: _archivedAt, ...rest } = notification
        return rest
      })
      await writeStore({
        root: props.root,
        store: { schemaVersion: storeSchemaVersion, notifications },
      })
    },
  })
  return listNotifications({
    root: props.root,
    scope: props.scope,
    includeArchived: props.includeArchived,
  })
}

/** Mark inbox records in the visible scope read; they stay in the inbox. */
export async function setNotificationsRead(props: {
  root: string
  scope: NotificationScope
  ids?: string[]
  includeArchived?: boolean
  now?: string
}): Promise<NotificationListView> {
  const now = props.now ?? new Date().toISOString()
  const ids = props.ids ? new Set(props.ids) : null
  await withLocalStoreLock({
    root: props.root,
    name: 'notifications',
    run: async () => {
      const store = await readNotificationStore({ root: props.root })
      let changed = false
      const notifications = store.notifications.map((notification) => {
        if (!matchesScope({ notification, scope: props.scope })) return notification
        if (ids && !ids.has(notification.id)) return notification
        if (notification.readAt) return notification
        changed = true
        return { ...notification, readAt: now }
      })
      if (!changed) return
      await writeStore({
        root: props.root,
        store: { schemaVersion: storeSchemaVersion, notifications },
      })
    },
  })
  return listNotifications({
    root: props.root,
    scope: props.scope,
    includeArchived: props.includeArchived,
  })
}

/**
 * Turn completed or failed feature-agent turns into inbox entries. The
 * activity timestamp is part of the key, so repeated sidebar syncs collapse to
 * one notification while a later turn creates another.
 */
export async function syncAgentActivityNotifications(props: {
  root: string
}): Promise<{ created: AgentNotification[] }> {
  const discovered = await discoverFeatures({ root: props.root })
  const boundFeatureId = readBoundFeature().featureId
  const features = boundFeatureId
    ? discovered.features.filter((feature) => feature.id === boundFeatureId)
    : discovered.features
  const pending: NewNotification[] = []
  const readAgents = new Set<string>()
  await Promise.all(
    features.map(async (feature) => {
      try {
        const bundle = await loadFeatureBundle({
          root: props.root,
          featureId: feature.id,
        })
        const goal =
          bundle.feature.discovery.desiredOutcome?.trim() ||
          bundle.feature.description?.trim()
        const agents = readFeatureAgents({
          state: bundle.state,
          ...(goal ? { legacyGoal: { name: bundle.feature.title, goal } } : {}),
        }).agents
        agents.forEach((agent) => {
          if (agent.archivedAt || agent.workingSince || !agent.lastAgentActivityAt) return
          if (agent.lastReadAt && agent.lastAgentActivityAt <= agent.lastReadAt)
            readAgents.add(`${feature.id}\u0000${agent.id}`)
          const failed = Boolean(agent.lastError)
          pending.push({
            kind: 'agent-activity',
            featureId: feature.id,
            agentId: agent.id,
            title: failed
              ? `${agent.name} hit an error`
              : `${agent.name} finished its turn`,
            body: failed
              ? `${feature.title}: ${agent.lastError ?? 'The agent stopped with an error.'}`
              : `${feature.title}: it is done and ready for your review.`,
            dedupeKey: `agent-activity:${feature.id}:${agent.id}:${agent.lastAgentActivityAt}`,
          })
        })
      } catch {
        // One unreadable feature must not take down the inbox; the feature views
        // surface the diagnostic for that feature.
      }
    }),
  )
  if (pending.length === 0) return { created: [] }
  const result = await upsertNotifications({
    root: props.root,
    notifications: pending,
    isRead: (notification) =>
      notification.kind === 'agent-activity' &&
      readAgents.has(`${notification.featureId}\u0000${notification.agentId ?? ''}`),
  })
  return { created: result.created }
}

const clipSnippet = (props: { text: string; length: number }): string => {
  const flat = props.text.replace(/\s+/g, ' ').trim()
  return flat.length > props.length ? `${flat.slice(0, props.length - 1)}…` : flat
}

/**
 * Turn completed or failed regular agent conversations (including Personal
 * Assistant) into persistent inbox entries. Only reads a conversation's last
 * message when its activity timestamp is not already in the notification store.
 */
export async function syncConversationActivityNotifications(props: {
  root: string
  isPersonal?: boolean
}): Promise<{ created: AgentNotification[] }> {
  const reader = createAgentConversationSummaryReader({ root: props.root })
  const { summaries } = await reader.list().catch(() => ({ summaries: [] }))
  const candidates = summaries.filter(
    (summary) =>
      !summary.archivedAt &&
      !summary.workingSince &&
      Boolean(summary.lastActivityAt) &&
      summary.messageCount > 0,
  )
  if (candidates.length === 0) return { created: [] }
  const existingStore = await readNotificationStore({ root: props.root }).catch(() =>
    emptyStore(),
  )
  const existingKeys = new Set(
    existingStore.notifications.map((notification) => notification.dedupeKey),
  )
  const pending: NewNotification[] = await Promise.all(
    candidates.map(async (summary): Promise<NewNotification> => {
      const dedupeKey = `conversation-activity:${summary.id}:${summary.lastActivityAt}`
      const label = (summary.title?.trim() || summary.typeName).slice(0, 160)
      const failed = Boolean(summary.lastError)
      let body: string | undefined = failed
        ? summary.lastError
        : existingKeys.has(dedupeKey)
          ? undefined
          : await getAgentConversation({ root: props.root, id: summary.id })
              .then(
                (conversation) =>
                  [...conversation.messages]
                    .reverse()
                    .find((message) => message.role === 'agent')?.text,
              )
              .catch(() => undefined)
      if (body) body = clipSnippet({ text: body, length: 300 })
      return {
        kind: 'conversation-activity',
        featureId: '',
        conversationId: summary.id,
        ...(props.isPersonal ? { isPersonal: true } : {}),
        title: failed ? `${label} hit an error` : `${label} finished its turn`,
        ...(body
          ? { body }
          : !existingKeys.has(dedupeKey)
            ? { body: 'Finished its turn.' }
            : {}),
        dedupeKey,
      }
    }),
  )
  // Reading a conversation's latest message in chat settles every activity
  // entry for it, so the inbox does not keep turns the person already saw.
  const readConversations = new Set(
    candidates.filter((summary) => !summary.unread).map((summary) => summary.id),
  )
  const result = await upsertNotifications({
    root: props.root,
    notifications: pending,
    isRead: (notification) =>
      notification.kind === 'conversation-activity' &&
      Boolean(notification.conversationId) &&
      readConversations.has(notification.conversationId!),
  })
  return { created: result.created }
}
