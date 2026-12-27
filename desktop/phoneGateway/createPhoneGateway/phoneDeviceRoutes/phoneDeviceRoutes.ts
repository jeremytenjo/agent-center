import type { HostNotification } from '../../../notifications/notificationProtocol'
import { EMAIL_NOTIFICATION_SOURCE } from '../../../../src/modules/email/core/emailNotifications/emailNotifications'
import { PERSONAL_NOTIFICATION_SOURCE } from '../../../../src/core/agents/notifications/notifications'
import { phoneProjectId } from '../../../../src/modules/phoneAccess/server/phoneProjectId/phoneProjectId'
import { pushRoute } from '../../../../src/modules/phoneAccess/core/phonePushEvents/phonePushEvents'
import { phonePageUrl } from '../../../../src/modules/phoneAccess/core/phoneUrls/phoneUrls'
import {
  type Project,
  sendJson,
  readJsonBody,
  sendError,
} from '../gatewayHttp/gatewayHttp'
import type {
  PhoneGatewayContext,
  PhoneGatewayDevice,
} from '../phoneGatewayTypes/phoneGatewayTypes'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { phonePushSubscriptionSchema } from '../../../../src/modules/phoneAccess/core/phonePushSubscription/phonePushSubscription'
import { phoneCapabilities } from '../../../../src/modules/phoneAccess/core/phoneCapabilities/phoneCapabilities'

function toPhoneNotification(item: HostNotification) {
  const isEmail = item.kind === 'email' || item.projectPath === EMAIL_NOTIFICATION_SOURCE
  const isPersonal =
    item.projectPath === PERSONAL_NOTIFICATION_SOURCE ||
    ('isPersonal' in item && item.isPersonal === true)
  const sourceId = isEmail
    ? 'email'
    : isPersonal
      ? 'personal'
      : phoneProjectId({ directory: item.projectPath }).id
  const route = isEmail
    ? item.kind === 'email'
      ? pushRoute({
          email: { accountId: item.emailAccountId, threadId: item.emailThreadId },
        })
      : { url: phonePageUrl({ kind: 'email' }), tag: `email:${item.id}` }
    : isPersonal
      ? pushRoute({
          personal: true,
          ...('conversationId' in item && item.conversationId
            ? { conversationId: item.conversationId }
            : {}),
        })
      : 'conversationId' in item && item.conversationId && !item.featureId
        ? pushRoute({ projectId: sourceId, conversationId: item.conversationId })
        : pushRoute({
            projectId: sourceId,
            feature: {
              featureId: item.featureId,
              ...('agentId' in item && item.agentId ? { agentId: item.agentId } : {}),
            },
          })
  return {
    id: item.id,
    sourceId,
    kind: item.kind,
    title: item.title,
    ...(item.body ? { body: item.body } : {}),
    projectName: item.projectName,
    url: route.url,
    createdAt: item.createdAt,
    ...(item.readAt ? { readAt: item.readAt } : {}),
    ...(item.archivedAt ? { archivedAt: item.archivedAt } : {}),
  }
}

function resolveNotificationItems(
  raw: unknown,
  projectById: (id: string) => Project | undefined,
): { projectPath: string; id: string }[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const resolved: { projectPath: string; id: string }[] = []
  raw.forEach((entry) => {
    if (!entry || typeof entry !== 'object') return
    const { sourceId, id } = entry as { sourceId?: unknown; id?: unknown }
    if (typeof sourceId !== 'string' || typeof id !== 'string' || !id) return
    if (sourceId === 'email') {
      resolved.push({ projectPath: EMAIL_NOTIFICATION_SOURCE, id })
      return
    }
    if (sourceId === 'personal') {
      resolved.push({ projectPath: PERSONAL_NOTIFICATION_SOURCE, id })
      return
    }
    const project = projectById(sourceId)
    if (project) resolved.push({ projectPath: project.path, id })
  })
  return resolved
}

/** Routes a paired phone uses for its own state: push, presence, notifications, host update and projects. */
export async function handleDeviceRoute(
  gateway: PhoneGatewayContext,
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  method: string,
  device: PhoneGatewayDevice,
): Promise<boolean> {
  const { props, activeDevices, currentTime, projectById } = gateway
  if (url.pathname === '/gateway/push' && device) {
    if (method === 'GET')
      return sendJson(response, 200, {
        publicKey: props.pushPublicKey(),
        subscribed: Boolean(device.push),
      })
    if (method === 'POST') {
      const body = (await readJsonBody(request).catch(() => ({}))) as {
        subscription?: unknown
      }
      const parsed = phonePushSubscriptionSchema.safeParse(body.subscription)
      if (!parsed.success)
        return sendError(response, 400, 'This browser’s push service is not supported.')
      props.devices.setPush({ id: device.id, subscription: parsed.data })
      return sendJson(response, 200, { subscribed: true })
    }
    if (method === 'DELETE') {
      props.devices.setPush({ id: device.id, subscription: null })
      return sendJson(response, 200, { subscribed: false })
    }
  }

  if (url.pathname === '/gateway/presence' && method === 'POST' && device) {
    const body = (await readJsonBody(request).catch(() => ({}))) as {
      active?: unknown
    }
    if (body.active === true) activeDevices.set(device.id, currentTime())
    else activeDevices.delete(device.id)
    return sendJson(response, 200, { active: body.active === true })
  }

  if (url.pathname === '/gateway/notifications' && method === 'GET' && device) {
    if (!props.notifications)
      return sendJson(response, 200, { notifications: [], unreadCount: 0 })
    const includeArchived = url.searchParams.get('includeArchived') === '1'
    const refreshParam = url.searchParams.get('refresh')
    const refresh =
      refreshParam === '1' ? true : refreshParam === 'activity' ? 'background' : false
    const view = await props.notifications.list({ includeArchived, refresh })
    return sendJson(response, 200, {
      notifications: view.notifications.map(toPhoneNotification),
      unreadCount: view.unreadCount,
    })
  }

  if (url.pathname === '/gateway/notifications/read' && method === 'POST' && device) {
    if (props.notifications) {
      const body = (await readJsonBody(request).catch(() => ({}))) as {
        items?: unknown
      }
      const items = resolveNotificationItems(body.items, projectById)
      await props.notifications.markRead(items ? { items } : {})
    }
    return sendJson(response, 200, { ok: true })
  }

  if (url.pathname === '/gateway/notifications/archive' && method === 'POST' && device) {
    if (props.notifications) {
      const body = (await readJsonBody(request).catch(() => ({}))) as {
        archived?: unknown
        items?: unknown
      }
      const items = resolveNotificationItems(body.items, projectById)
      await props.notifications.archive({
        archived: body.archived !== false,
        ...(items ? { items } : {}),
      })
    }
    return sendJson(response, 200, { ok: true })
  }

  if (url.pathname === '/gateway/capabilities' && method === 'GET')
    return sendJson(response, 200, phoneCapabilities())

  if (url.pathname === '/gateway/host-update' && device) {
    if (method === 'GET') {
      const status = props.hostUpdate
        ? await props.hostUpdate.status()
        : { available: false, preparing: false, phase: 'idle' as const }
      return sendJson(response, 200, status)
    }
    if (method === 'POST') {
      if (!props.hostUpdate)
        return sendError(response, 404, 'Host updates are not available.')
      try {
        await props.hostUpdate.apply()
        return sendJson(response, 200, { ok: true })
      } catch (reason) {
        return sendError(
          response,
          409,
          reason instanceof Error ? reason.message : String(reason),
        )
      }
    }
  }

  if (url.pathname === '/gateway/projects' && method === 'GET') {
    const projects = await Promise.all(
      props.projects().map(async (project) => {
        const counts =
          project.available && props.projectCounts
            ? await props.projectCounts(project.path).catch(() => undefined)
            : undefined
        return {
          id: phoneProjectId({ directory: project.path }).id,
          name: project.name,
          available: project.available,
          ...(counts ? counts : {}),
        }
      }),
    )
    return sendJson(response, 200, { projects })
  }

  const logoRequest = /^\/gateway\/projects\/([a-f0-9]{16})\/logo$/.exec(url.pathname)
  if (logoRequest && method === 'GET') {
    const project = projectById(logoRequest[1])
    const logo = project?.available
      ? await props.projectLogo?.(project.path).catch(() => undefined)
      : undefined
    const image = logo ? /^data:([\w./+-]+);base64,(.*)$/.exec(logo) : null
    if (!image) return sendError(response, 404, 'This project has no logo.')
    response.writeHead(200, {
      'Content-Type': image[1],
      'Cache-Control': 'private, max-age=300',
      // An SVG logo is shown as an image, never as a document that runs code.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    })
    response.end(Buffer.from(image[2], 'base64'))
    return true
  }
  return false
}
