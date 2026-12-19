import { z } from 'zod'

const sessionSchema = z.object({
  paired: z.boolean(),
  device: z.object({ name: z.string() }).optional(),
})

const projectsSchema = z.object({
  projects: z.array(
    z.object({ id: z.string(), name: z.string(), available: z.boolean() }),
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
