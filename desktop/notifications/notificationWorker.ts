import { syncMergeReviews } from '../../src/core/agents/mergeReview/mergeReview'
import {
  listNotifications,
  setNotificationsArchived,
  syncAgentActivityNotifications,
} from '../../src/core/agents/notifications/notifications'
import type {
  NotificationWorkerRequest,
  NotificationWorkerResponse,
  ProjectNotifications,
} from './notificationProtocol'

/**
 * Runs in an Electron utility process so loading every project's feature plans
 * never blocks the window. It only calls the shared notification core, once
 * per registered project root the host hands it.
 */

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

async function handle(
  request: NotificationWorkerRequest,
): Promise<NotificationWorkerResponse['result']> {
  if (request.type === 'list') {
    const projects = await Promise.all(
      request.projects.map(async (project): Promise<ProjectNotifications> => {
        try {
          if (project.sync !== 'none') {
            await syncAgentActivityNotifications({ root: project.path })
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
    )
    return { projects }
  }
  await Promise.all(
    request.targets.map((target) =>
      setNotificationsArchived({
        root: target.path,
        scope: { kind: 'global' },
        ...(target.ids ? { ids: target.ids } : {}),
        archived: request.archived,
      }),
    ),
  )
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
