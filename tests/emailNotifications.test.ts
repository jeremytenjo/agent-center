import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createNotificationHub,
  mergeProjectNotifications,
} from '../desktop/notifications/notifications'
import type {
  NotificationWorkerRequest,
  NotificationWorkerResponse,
} from '../desktop/notifications/notificationProtocol'
import {
  EMAIL_NOTIFICATION_SOURCE,
  mergeEmailThreadNotifications,
  type EmailNotification,
} from '../src/modules/email/core/emailNotifications/emailNotifications'
import type { EmailAccount, EmailThreadSummary } from '../src/schemas/email.schema'

const sampleAccount: EmailAccount = {
  id: 'work',
  label: 'Work',
  email: 'alex@example.com',
  mode: 'oauth',
  connectedAt: '2026-12-18T12:00:00.000Z',
}

const makeThread = (
  props: Partial<EmailThreadSummary> & { id: string },
): EmailThreadSummary => ({
  id: props.id,
  subject: props.subject ?? 'Project update',
  snippet: props.snippet ?? 'Quick update on the release.',
  from: props.from ?? 'Sam Lee <sam@example.com>',
  to: props.to ?? 'alex@example.com',
  date: props.date ?? '2026-12-18T18:00:00.000Z',
  messageCount: props.messageCount ?? 1,
  unread: props.unread ?? true,
  starred: props.starred ?? false,
  labelIds: props.labelIds ?? ['INBOX', 'UNREAD'],
})

test('mergeEmailThreadNotifications syncs unread threads, preserves archived state, and auto-archives read threads', () => {
  const first = mergeEmailThreadNotifications({
    existing: [],
    accounts: [sampleAccount],
    syncedByAccount: new Map([
      [
        'work',
        [
          makeThread({
            id: 't-1',
            subject: 'Invoice #42',
            date: '2026-12-18T19:00:00.000Z',
          }),
          makeThread({
            id: 't-2',
            subject: 'Design review',
            date: '2026-12-18T18:00:00.000Z',
          }),
        ],
      ],
    ]),
    now: '2026-12-18T19:05:00.000Z',
  })

  assert.equal(first.notifications.length, 2)
  assert.equal(first.notifications[0]?.id, 'email:work:t-1')
  assert.equal(first.notifications[0]?.title, 'Invoice #42')
  assert.equal(first.notifications[0]?.body, 'Sam Lee — Quick update on the release.')
  assert.equal(first.notifications[0]?.emailAccountLabel, 'alex@example.com')

  // Mark t-1 as archived by the user, and suppose t-2 was read in Gmail (no longer in unread list).
  const withArchived: EmailNotification[] = first.notifications.map((item) =>
    item.id === 'email:work:t-1'
      ? { ...item, archivedAt: '2026-12-18T19:10:00.000Z' }
      : item,
  )
  const second = mergeEmailThreadNotifications({
    existing: withArchived,
    accounts: [sampleAccount],
    syncedByAccount: new Map([
      [
        'work',
        [
          makeThread({
            id: 't-1',
            subject: 'Invoice #42',
            date: '2026-12-18T19:00:00.000Z',
          }),
        ],
      ],
    ]),
    now: '2026-12-18T19:15:00.000Z',
  })

  const t1 = second.notifications.find((item) => item.id === 'email:work:t-1')
  const t2 = second.notifications.find((item) => item.id === 'email:work:t-2')
  assert.equal(t1?.archivedAt, '2026-12-18T19:10:00.000Z')
  assert.equal(t2?.archivedAt, '2026-12-18T19:15:00.000Z')
})

test('notification hub merges email notifications and routes email archive requests', async () => {
  const emailItem: EmailNotification = {
    id: 'email:work:t-1',
    kind: 'email',
    featureId: '',
    title: 'Launch checklist',
    body: 'Sam Lee — Ready to ship',
    dedupeKey: 'email:work:t-1',
    createdAt: '2026-12-18T20:00:00.000Z',
    emailAccountId: 'work',
    emailAccountLabel: 'alex@example.com',
    emailThreadId: 't-1',
  }

  const merged = mergeProjectNotifications({
    projects: [
      {
        name: 'Email',
        path: EMAIL_NOTIFICATION_SOURCE,
        notifications: [emailItem],
      },
    ],
  })
  assert.equal(merged.unreadCount, 1)
  assert.equal(merged.notifications[0]?.projectName, 'alex@example.com')
  assert.equal(merged.notifications[0]?.projectPath, EMAIL_NOTIFICATION_SOURCE)

  const received: NotificationWorkerRequest[] = []
  let messageListener: ((response: NotificationWorkerResponse) => void) | undefined
  const hub = createNotificationHub({
    worker: () => ({
      postMessage: (request) => {
        received.push(request)
        messageListener?.({ id: request.id, result: { projects: [] } })
      },
      onMessage: (listener) => {
        messageListener = listener
      },
      onExit: () => undefined,
    }),
    projects: () => [{ name: 'App', path: '/repo/app' }],
    currentProject: () => '/repo/app',
    emailRoot: () => '/global-settings',
    shouldAnnounce: () => false,
    announce: () => undefined,
    onChange: () => undefined,
  })

  await hub.list({ includeArchived: false, refresh: false })
  assert.equal(received[0]?.type, 'list')
  if (received[0]?.type === 'list') {
    assert.deepEqual(received[0].email, { root: '/global-settings', sync: 'none' })
  }

  await hub.archive({
    archived: true,
    items: [{ projectPath: EMAIL_NOTIFICATION_SOURCE, id: 'email:work:t-1' }],
  })
  const archiveReq = received[1]
  assert.equal(archiveReq?.type, 'archive')
  if (archiveReq?.type === 'archive') {
    assert.deepEqual(archiveReq.targets, [])
    assert.deepEqual(archiveReq.email, {
      root: '/global-settings',
      ids: ['email:work:t-1'],
    })
  }

  await hub.markRead({})
  const readReq = received[2]
  assert.equal(readReq?.type, 'read')
  if (readReq?.type === 'read') {
    assert.deepEqual(readReq.targets, [{ path: '/repo/app' }])
    assert.deepEqual(readReq.email, { root: '/global-settings' })
  }

  const readView = mergeProjectNotifications({
    projects: [
      {
        name: 'Email',
        path: EMAIL_NOTIFICATION_SOURCE,
        notifications: [{ ...emailItem, readAt: '2026-12-18T21:00:00.000Z' }],
      },
    ],
  })
  assert.equal(readView.notifications.length, 1)
  assert.equal(readView.unreadCount, 0)
})

test('a resynced unread thread keeps its read state', () => {
  const existing: EmailNotification = {
    id: 'email:work:t-1',
    kind: 'email',
    featureId: '',
    title: 'Launch checklist',
    dedupeKey: 'email:work:t-1',
    createdAt: '2026-12-18T20:00:00.000Z',
    readAt: '2026-12-18T21:00:00.000Z',
    emailAccountId: 'work',
    emailAccountLabel: 'alex@example.com',
    emailThreadId: 't-1',
  }
  const merged = mergeEmailThreadNotifications({
    existing: [existing],
    accounts: [sampleAccount],
    syncedByAccount: new Map([['work', [makeThread({ id: 't-1', unread: true })]]]),
  })
  assert.equal(merged.notifications[0]?.readAt, '2026-12-18T21:00:00.000Z')
  assert.equal(merged.notifications[0]?.archivedAt, undefined)
})
