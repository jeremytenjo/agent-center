import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createNotificationHub,
  findNewNotifications,
  mergeProjectNotifications,
  type NotificationWorker,
} from '../desktop/notifications/notifications'
import type {
  HostNotification,
  NotificationWorkerRequest,
  NotificationWorkerResponse,
  ProjectNotifications,
} from '../desktop/notifications/notificationProtocol'

const entry = (props: { id: string; createdAt: string; archivedAt?: string }) => ({
  id: props.id,
  kind: 'agent-activity' as const,
  featureId: 'feature-a',
  agentId: 'agent-1',
  title: `Notification ${props.id}`,
  dedupeKey: `key-${props.id}`,
  createdAt: props.createdAt,
  ...(props.archivedAt ? { archivedAt: props.archivedAt } : {}),
})

test('merges every project inbox newest first and tags the project', () => {
  const view = mergeProjectNotifications({
    projects: [
      {
        name: 'alpha',
        path: '/alpha',
        notifications: [entry({ id: 'a1', createdAt: '2026-11-01T00:00:00.000Z' })],
      },
      {
        name: 'beta',
        path: '/beta',
        notifications: [entry({ id: 'b1', createdAt: '2026-11-02T00:00:00.000Z' })],
        error: 'boom',
      },
    ],
  })
  assert.deepEqual(
    view.notifications.map((item) => [item.id, item.projectName, item.projectPath]),
    [
      ['b1', 'beta', '/beta'],
      ['a1', 'alpha', '/alpha'],
    ],
  )
  assert.equal(view.unreadCount, 2)
  assert.deepEqual(view.errors, [{ projectName: 'beta', message: 'boom' }])
})

test('the first poll is a baseline and later polls report only unseen inbox entries', () => {
  const tag = (
    item: ReturnType<typeof entry>,
    projectPath: string,
  ): HostNotification => ({
    ...item,
    projectName: projectPath.slice(1),
    projectPath,
  })
  const old = tag(entry({ id: 'n1', createdAt: '2026-11-01T00:00:00.000Z' }), '/alpha')
  const first = findNewNotifications({ seen: null, notifications: [old] })
  assert.deepEqual(first.fresh, [])
  // The same id in another project is a different notification.
  const sameIdElsewhere = { ...old, projectPath: '/beta', projectName: 'beta' }
  const archived = tag(
    entry({ id: 'n2', createdAt: '2026-11-02T00:00:00.000Z', archivedAt: 'x' }),
    '/alpha',
  )
  const second = findNewNotifications({
    seen: first.seen,
    notifications: [old, sameIdElsewhere, archived],
  })
  assert.deepEqual(
    second.fresh.map((item) => item.projectPath),
    ['/beta'],
  )
})

const fakeWorker = (props: {
  respond: (request: NotificationWorkerRequest) => ProjectNotifications[]
  requests: NotificationWorkerRequest[]
}): NotificationWorker => {
  let listener: ((message: NotificationWorkerResponse) => void) | undefined
  return {
    postMessage: (request) => {
      props.requests.push(request)
      queueMicrotask(() =>
        listener?.({
          id: request.id,
          result: { projects: props.respond(request) },
        }),
      )
    },
    onMessage: (next) => {
      listener = next
    },
    onExit: () => undefined,
  }
}

test('an entry already read in chat is never reported as new', () => {
  const tag = (item: ReturnType<typeof entry>): HostNotification => ({
    ...item,
    projectName: 'alpha',
    projectPath: '/alpha',
  })
  const first = findNewNotifications({ seen: null, notifications: [] })
  const read = {
    ...tag(entry({ id: 'r1', createdAt: '2026-11-03T00:00:00.000Z' })),
    readAt: '2026-11-03T00:00:01.000Z',
  }
  const unread = tag(entry({ id: 'u1', createdAt: '2026-11-03T00:00:00.000Z' }))
  const next = findNewNotifications({ seen: first.seen, notifications: [read, unread] })
  assert.deepEqual(
    next.fresh.map((item) => item.id),
    ['u1'],
  )
})

test('the hub announces new entries only while the window is in the background', async () => {
  const requests: NotificationWorkerRequest[] = []
  let inbox = [entry({ id: 'n1', createdAt: '2026-11-01T00:00:00.000Z' })]
  let focused = false
  const announced: string[] = []
  const counts: number[] = []
  const hub = createNotificationHub({
    worker: () =>
      fakeWorker({
        requests,
        respond: () => [{ name: 'alpha', path: '/alpha', notifications: inbox }],
      }),
    projects: () => [
      { name: 'alpha', path: '/alpha' },
      { name: 'beta', path: '/beta' },
    ],
    currentProject: () => '/alpha',
    shouldAnnounce: () => !focused,
    announce: (item) => announced.push(`${item.projectName}:${item.id}`),
    onChange: () => undefined,
    onUnreadCount: (count) => counts.push(count),
  })
  await hub.poll()
  inbox = [...inbox, entry({ id: 'n2', createdAt: '2026-11-02T00:00:00.000Z' })]
  await hub.poll()
  focused = true
  inbox = [...inbox, entry({ id: 'n3', createdAt: '2026-11-03T00:00:00.000Z' })]
  await hub.poll()
  assert.deepEqual(announced, ['alpha:n2'])
  assert.deepEqual(counts, [1, 2, 3])
  const first = requests[0]
  assert.equal(first?.type, 'list')
  // The open project syncs merge reviews too; other projects sync agent activity.
  assert.deepEqual(
    first?.type === 'list' ? first.projects.map((project) => project.sync) : [],
    ['full', 'activity'],
  )
})

test('a background refresh runs the activity sync and reuses a poll that just ran', async () => {
  const requests: NotificationWorkerRequest[] = []
  const hub = createNotificationHub({
    worker: () => fakeWorker({ requests, respond: () => [] }),
    projects: () => [
      { name: 'alpha', path: '/alpha' },
      { name: 'beta', path: '/beta' },
    ],
    currentProject: () => '/alpha',
    shouldAnnounce: () => false,
    announce: () => undefined,
    onChange: () => undefined,
  })
  const syncs = () =>
    requests.map((request) =>
      request.type === 'list' ? request.projects.map((project) => project.sync) : [],
    )
  await hub.list({ includeArchived: false, refresh: 'background' })
  // The activity sync, then the plain list that answers the request.
  assert.deepEqual(syncs(), [
    ['full', 'activity'],
    ['none', 'none'],
  ])
  await hub.list({ includeArchived: false, refresh: 'background' })
  assert.deepEqual(syncs().slice(2), [['none', 'none']])
})

test('the hub archives per project and only for registered projects', async () => {
  const requests: NotificationWorkerRequest[] = []
  const hub = createNotificationHub({
    worker: () => fakeWorker({ requests, respond: () => [] }),
    projects: () => [
      { name: 'alpha', path: '/alpha' },
      { name: 'beta', path: '/beta' },
    ],
    currentProject: () => undefined,
    shouldAnnounce: () => false,
    announce: () => undefined,
    onChange: () => undefined,
  })
  await hub.archive({
    archived: true,
    items: [
      { projectPath: '/alpha', id: 'n1' },
      { projectPath: '/beta', id: 'n2' },
      { projectPath: '/elsewhere', id: 'n3' },
    ],
  })
  await hub.archive({ archived: true })
  assert.deepEqual(
    requests.map((request) => (request.type === 'archive' ? request.targets : [])),
    [
      [
        { path: '/alpha', ids: ['n1'] },
        { path: '/beta', ids: ['n2'] },
      ],
      [{ path: '/alpha' }, { path: '/beta' }],
    ],
  )
})
