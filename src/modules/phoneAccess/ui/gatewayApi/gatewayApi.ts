import { z } from 'zod'
import { setPhoneBadge } from '../phonePwaState/phonePwaState'

const sessionSchema = z.object({
  paired: z.boolean(),
  device: z.object({ name: z.string() }).optional(),
})

const projectsSchema = z.object({
  projects: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      available: z.boolean(),
      runningCount: z.number().int().nonnegative().optional(),
      unreadCount: z.number().int().nonnegative().optional(),
    }),
  ),
})

export type PhoneProject = z.infer<typeof projectsSchema>['projects'][number]

/** A gateway request outside any project: the session, pairing, and the project list. */
async function gatewayRequest<T>(props: {
  path: string
  schema: z.ZodType<T>
  body?: unknown
}): Promise<T> {
  const response = await fetch(props.path, {
    method: props.body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(props.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(props.body === undefined ? {} : { body: JSON.stringify(props.body) }),
  })
  const body: unknown = await response.json().catch(() => ({}))
  if (!response.ok)
    throw new Error(
      (body as { error?: { message?: string } }).error?.message ??
        `${response.status} ${response.statusText}`,
    )
  return props.schema.parse(body)
}

export const readPhoneSession = () =>
  gatewayRequest({ path: '/gateway/session', schema: sessionSchema })

export const pairPhone = (props: { code: string; name: string }) =>
  gatewayRequest({
    path: '/gateway/pair',
    schema: z.object({ paired: z.boolean() }),
    body: { code: props.code, name: props.name },
  })

export const readPhoneProjects = () =>
  gatewayRequest({ path: '/gateway/projects', schema: projectsSchema })

/** The project's logo image; it answers 404 when the project has none. */
export const phoneProjectLogoUrl = (projectId: string): string =>
  `/gateway/projects/${projectId}/logo`

/** The project API through the gateway; `setApiBase` points the shared helpers here. */
export const projectApiBase = (projectId: string): string => `/p/${projectId}`

const pushStateSchema = z.object({ publicKey: z.string(), subscribed: z.boolean() })

export const readPushState = () =>
  gatewayRequest({ path: '/gateway/push', schema: pushStateSchema })

export const savePushSubscription = (props: { subscription: PushSubscriptionJSON }) =>
  gatewayRequest({
    path: '/gateway/push',
    schema: z.object({ subscribed: z.boolean() }),
    body: { subscription: props.subscription },
  })

export async function removePushSubscription(): Promise<void> {
  const response = await fetch('/gateway/push', {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
}

export const phoneNotificationSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  kind: z.enum([
    'agent-activity',
    'merge-review',
    'conversation-activity',
    'attention',
    'email',
  ]),
  title: z.string(),
  body: z.string().optional(),
  projectName: z.string(),
  url: z.string(),
  createdAt: z.string(),
  readAt: z.string().optional(),
  archivedAt: z.string().optional(),
})

export type PhoneNotification = z.infer<typeof phoneNotificationSchema>

const phoneNotificationsResponseSchema = z.object({
  notifications: z.array(phoneNotificationSchema),
  unreadCount: z.number(),
})

export type PhoneNotificationsResponse = z.infer<typeof phoneNotificationsResponseSchema>

export const readPhoneNotifications = (props?: {
  includeArchived?: boolean
  /** `'activity'` asks the Mac for the same quick sync as its periodic poll. */
  refresh?: boolean | 'activity'
}) => {
  const query = new URLSearchParams()
  if (props?.includeArchived) query.set('includeArchived', '1')
  if (props?.refresh)
    query.set('refresh', props.refresh === 'activity' ? 'activity' : '1')
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return gatewayRequest({
    path: `/gateway/notifications${suffix}`,
    schema: phoneNotificationsResponseSchema,
  }).then((view) => {
    void setPhoneBadge({ unreadCount: view.unreadCount })
    return view
  })
}

export const markPhoneNotificationsRead = (props?: {
  items?: { sourceId: string; id: string }[]
}) =>
  gatewayRequest({
    path: '/gateway/notifications/read',
    schema: z.object({ ok: z.boolean() }),
    body: props?.items ? { items: props.items } : {},
  }).then((result) => {
    void readPhoneNotifications().catch(() => undefined)
    return result
  })

export const archivePhoneNotifications = (props: {
  archived: boolean
  items?: { sourceId: string; id: string }[]
}) =>
  gatewayRequest({
    path: '/gateway/notifications/archive',
    schema: z.object({ ok: z.boolean() }),
    body: {
      archived: props.archived,
      ...(props.items ? { items: props.items } : {}),
    },
  }).then((result) => {
    void readPhoneNotifications().catch(() => undefined)
    return result
  })

const hostUpdateStatusSchema = z.object({
  available: z.boolean(),
  preparing: z.boolean(),
  phase: z.enum(['idle', 'preparing', 'waiting', 'failed']),
  reason: z.string().optional(),
  message: z.string().optional(),
  currentCommit: z.string().optional(),
})

export type PhoneHostUpdateStatus = z.infer<typeof hostUpdateStatusSchema>

export const readHostUpdateStatus = () =>
  gatewayRequest({ path: '/gateway/host-update', schema: hostUpdateStatusSchema })

export const applyHostUpdate = () =>
  gatewayRequest({
    path: '/gateway/host-update',
    schema: z.object({ ok: z.boolean() }),
    body: {},
  })

/** Reports whether the phone PWA is open in the foreground so pushes stay quiet while open. */
export function reportPhonePresence(props: { active: boolean }): void {
  void fetch('/gateway/presence', {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active: props.active }),
  }).catch(() => undefined)
}
