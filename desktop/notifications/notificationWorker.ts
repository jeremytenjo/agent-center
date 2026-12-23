import { syncMergeReviews } from '../../src/core/agents/mergeReview/syncMergeReviews/syncMergeReviews'
import {
  listNotifications,
  PERSONAL_NOTIFICATION_SOURCE,
  setNotificationsArchived,
  setNotificationsRead,
  syncAgentActivityNotifications,
  syncConversationActivityNotifications,
} from '../../src/core/agents/notifications/notifications'
import {
  EMAIL_NOTIFICATION_SOURCE,
  listEmailNotifications,
  setEmailNotificationsArchived,
  setEmailNotificationsRead,
  syncEmailNotifications,
} from '../../src/modules/email/core/emailNotifications/emailNotifications'
import type {
  NotificationWorkerRequest,
  NotificationWorkerResponse,
  ProjectNotifications,
} from './notificationProtocol'

/**
 * Runs in an Electron utility process so loading every project's feature plans
 * and syncing connected email accounts never blocks the window.
 */

const EMAIL_BACKGROUND_SYNC_INTERVAL_MS = 60_000
let lastEmailSyncAt = 0

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

async function listEmailSource(props: {
  root: string
  sync: 'none' | 'background' | 'full'
  includeArchived: boolean
}): Promise<ProjectNotifications[]> {
  const entries: ProjectNotifications[] = []
  try {
    const shouldSync =
      props.sync === 'full' ||
      (props.sync === 'background' &&
        Date.now() - lastEmailSyncAt >= EMAIL_BACKGROUND_SYNC_INTERVAL_MS)
    if (shouldSync) {
      lastEmailSyncAt = Date.now()
      const synced = await syncEmailNotifications({ root: props.root })
      synced.errors.forEach((failure) => {
        entries.push({
          name: failure.accountLabel,
          path: EMAIL_NOTIFICATION_SOURCE,
          notifications: [],
          error: failure.message,
        })
      })
    }
    const view = await listEmailNotifications({
      root: props.root,
      includeArchived: props.includeArchived,
    })
    if (view.notifications.length > 0) {
      entries.push({
        name: 'Email',
        path: EMAIL_NOTIFICATION_SOURCE,
        notifications: view.notifications,
      })
    }
  } catch (error) {
    entries.push({
      name: 'Email',
      path: EMAIL_NOTIFICATION_SOURCE,
      notifications: [],
      error: message(error),
    })
  }
  return entries
}

async function listPersonalSource(props: {
  root: string
  sync: 'none' | 'background' | 'full'
  includeArchived: boolean
}): Promise<ProjectNotifications[]> {
  try {
    if (props.sync !== 'none') {
      await syncConversationActivityNotifications({
        root: props.root,
        isPersonal: true,
      })
    }
    const view = await listNotifications({
      root: props.root,
      scope: { kind: 'global' },
      includeArchived: props.includeArchived,
    })
    if (view.notifications.length === 0) return []
    return [
      {
        name: 'Personal Assistant',
        path: PERSONAL_NOTIFICATION_SOURCE,
        notifications: view.notifications,
      },
    ]
  } catch (error) {
    return [
      {
        name: 'Personal Assistant',
        path: PERSONAL_NOTIFICATION_SOURCE,
        notifications: [],
        error: message(error),
      },
    ]
  }
}

async function handle(
  request: NotificationWorkerRequest,
): Promise<NotificationWorkerResponse['result']> {
  if (request.type === 'list') {
    const [projects, personalEntries, emailEntries] = await Promise.all([
      Promise.all(
        request.projects.map(async (project): Promise<ProjectNotifications> => {
          try {
            if (project.sync !== 'none') {
              await Promise.all([
                syncAgentActivityNotifications({ root: project.path }),
                syncConversationActivityNotifications({ root: project.path }),
              ])
              // Merge reviews read git state, so the host asks for them only for the
              // open project or an explicit refresh.
              if (project.sync === 'full')
                await syncMergeReviews({ root: project.path }).catch(() => undefined)
            }
            const view = await listNotifications({
              root: project.path,
              scope: { kind: 'global' },
              includeArchived: request.includeArchived,
            })
            return {
              name: project.name,
              path: project.path,
              notifications: view.notifications,
            }
          } catch (error) {
            return {
              name: project.name,
              path: project.path,
              notifications: [],
              error: message(error),
            }
          }
        }),
      ),
      request.personal
        ? listPersonalSource({
            root: request.personal.root,
            sync: request.personal.sync,
            includeArchived: request.includeArchived,
          })
        : Promise.resolve([]),
      request.email
        ? listEmailSource({
            root: request.email.root,
            sync: request.email.sync,
            includeArchived: request.includeArchived,
          })
        : Promise.resolve([]),
    ])
    return { projects: [...projects, ...personalEntries, ...emailEntries] }
  }
  if (request.type === 'read') {
    await Promise.all([
      ...request.targets.map((target) =>
        setNotificationsRead({
          root: target.path,
          scope: { kind: 'global' },
          ...(target.ids ? { ids: target.ids } : {}),
        }),
      ),
      ...(request.personal
        ? [
            setNotificationsRead({
              root: request.personal.root,
              scope: { kind: 'global' },
              ...(request.personal.ids ? { ids: request.personal.ids } : {}),
            }),
          ]
        : []),
      ...(request.email
        ? [
            setEmailNotificationsRead({
              root: request.email.root,
              ...(request.email.ids ? { ids: request.email.ids } : {}),
            }),
          ]
        : []),
    ])
    return { projects: [] }
  }
  await Promise.all([
    ...request.targets.map((target) =>
      setNotificationsArchived({
        root: target.path,
        scope: { kind: 'global' },
        ...(target.ids ? { ids: target.ids } : {}),
        archived: request.archived,
      }),
    ),
    ...(request.personal
      ? [
          setNotificationsArchived({
            root: request.personal.root,
            scope: { kind: 'global' },
            ...(request.personal.ids ? { ids: request.personal.ids } : {}),
            archived: request.archived,
          }),
        ]
      : []),
    ...(request.email
      ? [
          setEmailNotificationsArchived({
            root: request.email.root,
            ...(request.email.ids ? { ids: request.email.ids } : {}),
            archived: request.archived,
          }),
        ]
      : []),
  ])
  return { projects: [] }
}

process.parentPort.on('message', (event) => {
  const request = event.data as NotificationWorkerRequest
  void handle(request)
    .then((result) =>
      process.parentPort.postMessage({
        id: request.id,
        result,
      } satisfies NotificationWorkerResponse),
    )
    .catch((error: unknown) =>
      process.parentPort.postMessage({
        id: request.id,
        error: message(error),
      } satisfies NotificationWorkerResponse),
    )
})
