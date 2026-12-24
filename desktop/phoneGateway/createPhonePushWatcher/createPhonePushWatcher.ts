import { PERSONAL_NOTIFICATION_SOURCE } from '../../../src/core/agents/notifications/notifications'
import { EMAIL_NOTIFICATION_SOURCE } from '../../../src/modules/email/core/emailNotifications/emailNotifications'
import {
  detectPushEvents,
  pushNotificationText,
  pushRoute,
  type PushAttention,
  type PushConversation,
  type PushEvent,
  type PushProjectState,
} from '../../../src/modules/phoneAccess/core/phonePushEvents/phonePushEvents'
import { phonePageUrl } from '../../../src/modules/phoneAccess/core/phoneUrls/phoneUrls'
import {
  EMAIL_PUSH_ICON,
  type PhonePushPayload,
  type PhonePushSubscription,
} from '../../../src/modules/phoneAccess/core/phonePushSubscription/phonePushSubscription'
import { phoneProjectId } from '../../../src/modules/phoneAccess/server/phoneProjectId/phoneProjectId'

type Project = { name: string; path: string; available: boolean }
type Target = { id: string; subscription: PhonePushSubscription }

const clip = (text: string, length: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat
}

/** How often conversations are checked while a phone has notifications on. */
export const PUSH_POLL_MS = 4000

/**
 * Watches every registered project's conversations and pushes to the phones
 * that turned notifications on: a finished or failed turn, and an approval
 * or question that waits for the person. Nothing runs while no phone is
 * subscribed, and events found while the person is at the Mac are only
 * recorded.
 */
export function createPhonePushWatcher(props: {
  projects: () => Project[]
  /** Personal Assistant's global root, watched for turns & scheduled job runs. */
  personalRoot?: () => string
  readConversations: (directory: string) => Promise<PushConversation[]>
  readAttention: (directory: string) => Promise<PushAttention[]>
  readLastAgentText: (
    directory: string,
    conversationId: string,
  ) => Promise<string | undefined>
  targets: () => Target[]
  send: (target: Target, payload: PhonePushPayload) => Promise<{ gone: boolean }>
  forget: (deviceId: string) => void
  shouldNotify: () => boolean
  /** Optional per-device suppression (e.g. skip pushes while that phone has the PWA open). */
  shouldNotifyTarget?: (deviceId: string) => boolean
  /** Optional hook so live approval/question events can also announce on Mac. */
  onAttentionEvent?: (props: {
    projectPath: string
    projectName: string
    personal: boolean
    event: PushEvent
  }) => void
  reportError: (error: unknown) => void
}) {
  const states = new Map<string, PushProjectState>()
  let timer: NodeJS.Timeout | undefined
  const tick = createProjectPoller({ props, states })

  /** Pushes desktop inbox entries: feature agent turns, merge reviews, and emails. */
  const announce = async (
    items: {
      kind?: string
      projectPath: string
      projectName: string
      title: string
      body?: string
      featureId: string
      agentId?: string
      conversationId?: string
      isPersonal?: boolean
      emailAccountId?: string
      emailThreadId?: string
    }[],
  ): Promise<void> => {
    const targets = props.targets()
    const notifyTargets = props.shouldNotifyTarget
      ? targets.filter((target) => props.shouldNotifyTarget?.(target.id) !== false)
      : targets
    // Regular conversation completions are already pushed at 4s latency by `tick()`.
    const pushable = items.filter((item) => item.kind !== 'conversation-activity')
    if (notifyTargets.length === 0 || pushable.length === 0 || !props.shouldNotify())
      return
    await Promise.all(
      pushable.map(async (item) => {
        const email =
          item.kind === 'email' || item.projectPath === EMAIL_NOTIFICATION_SOURCE
        const route = email
          ? item.emailAccountId && item.emailThreadId
            ? pushRoute({
                email: {
                  accountId: item.emailAccountId,
                  threadId: item.emailThreadId,
                },
              })
            : { url: phonePageUrl({ kind: 'email' }), tag: `email:${item.title}` }
          : item.isPersonal || item.projectPath === PERSONAL_NOTIFICATION_SOURCE
            ? pushRoute({
                personal: true,
                ...(item.conversationId ? { conversationId: item.conversationId } : {}),
              })
            : item.conversationId && !item.featureId
              ? pushRoute({
                  projectId: phoneProjectId({ directory: item.projectPath }).id,
                  conversationId: item.conversationId,
                })
              : pushRoute({
                  projectId: phoneProjectId({ directory: item.projectPath }).id,
                  feature: {
                    featureId: item.featureId,
                    ...(item.agentId ? { agentId: item.agentId } : {}),
                  },
                })
        const payload: PhonePushPayload = {
          title: clip(`${item.title} · ${item.projectName}`, 120),
          body: clip(item.body ?? '', 300),
          ...route,
          ...(email ? { icon: EMAIL_PUSH_ICON } : {}),
        }
        await Promise.all(
          notifyTargets.map(async (target) => {
            const result = await props.send(target, payload)
            if (result.gone) props.forget(target.id)
          }),
        )
      }),
    )
  }

  return {
    announce,
    tick,
    start(): void {
      timer ??= setInterval(() => void tick(), PUSH_POLL_MS)
      timer.unref?.()
    },
    stop(): void {
      if (timer) clearInterval(timer)
      timer = undefined
      states.clear()
    },
  }
}

function createProjectPoller({
  props,
  states,
}: {
  props: Parameters<typeof createPhonePushWatcher>[0]
  states: Map<string, PushProjectState>
}) {
  let running: Promise<void> | undefined

  const checkProject = async (
    project: Project & { personal?: boolean },
    targets: Target[],
  ): Promise<void> => {
    const [conversations, attention] = await Promise.all([
      props.readConversations(project.path),
      props.readAttention(project.path).catch(() => []),
    ])
    const { events, next } = detectPushEvents({
      previous: states.get(project.path) ?? null,
      conversations,
      attention,
    })
    states.set(project.path, next)
    const notifyTargets = props.shouldNotifyTarget
      ? targets.filter((target) => props.shouldNotifyTarget?.(target.id) !== false)
      : targets
    events
      .filter((event) => event.kind === 'approval' || event.kind === 'question')
      .forEach((event) =>
        props.onAttentionEvent?.({
          projectPath: project.path,
          projectName: project.name,
          personal: Boolean(project.personal),
          event,
        }),
      )
    if (events.length === 0 || !props.shouldNotify() || notifyTargets.length === 0) return
    const projectId = phoneProjectId({ directory: project.path }).id
    await Promise.all(
      events.map(async (event) => {
        const lastAgentText =
          event.kind === 'finished'
            ? await props
                .readLastAgentText(project.path, event.conversationId)
                .catch(() => undefined)
            : undefined
        const text = pushNotificationText({
          event,
          projectName: project.name,
          ...(lastAgentText ? { lastAgentText } : {}),
        })
        const route = project.personal
          ? pushRoute({ personal: true, conversationId: event.conversationId })
          : pushRoute({
              projectId,
              conversationId: event.conversationId,
              ...(event.feature ? { feature: event.feature } : {}),
            })
        const payload: PhonePushPayload = {
          ...text,
          ...route,
        }
        await Promise.all(
          notifyTargets.map(async (target) => {
            const result = await props.send(target, payload)
            if (result.gone) props.forget(target.id)
          }),
        )
      }),
    )
  }

  const tick = (): Promise<void> => {
    running ??= (async () => {
      const targets = props.targets()
      // With no phone subscribed, keep no baseline: the next subscriber starts fresh.
      if (targets.length === 0) {
        states.clear()
        return
      }
      const personal = props.personalRoot?.()
      const projects: (Project & { personal?: boolean })[] = [
        ...(personal
          ? [
              {
                name: 'Personal Assistant',
                path: personal,
                available: true,
                personal: true,
              },
            ]
          : []),
        ...props.projects().filter((project) => project.available),
      ]
      const known = new Set(projects.map((project) => project.path))
      ;[...states.keys()].forEach((path) => {
        if (!known.has(path)) states.delete(path)
      })
      await Promise.all(
        projects.map((project) =>
          checkProject(project, targets).catch(props.reportError),
        ),
      )
    })().finally(() => {
      running = undefined
    })
    return running
  }
  return tick
}
