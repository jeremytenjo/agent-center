import { z } from 'zod'

/**
 * The push services browsers subscribe with. The Mac posts notifications only
 * to these hosts, so a paired phone cannot point Agent Center at another
 * address on the network.
 */
const pushHosts = [
  /^web\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
]

export function isAllowedPushEndpoint(props: { endpoint: string }): { allowed: boolean } {
  try {
    const url = new URL(props.endpoint)
    return {
      allowed:
        url.protocol === 'https:' &&
        !url.port &&
        !url.username &&
        !url.password &&
        pushHosts.some((host) => host.test(url.hostname)),
    }
  } catch {
    return { allowed: false }
  }
}

/** A browser `PushSubscription` as `toJSON()` gives it. */
export const phonePushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(2_000)
    .refine((endpoint) => isAllowedPushEndpoint({ endpoint }).allowed, {
      message: 'Unsupported push service.',
    }),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z
      .string()
      .regex(/^[A-Za-z0-9_-]+=*$/)
      .max(200),
    auth: z
      .string()
      .regex(/^[A-Za-z0-9_-]+=*$/)
      .max(100),
  }),
})

export type PhonePushSubscription = z.infer<typeof phonePushSubscriptionSchema>

/** What a push carries to the phone's service worker. */
export const phonePushPayloadSchema = z.object({
  title: z.string().max(120),
  body: z.string().max(300),
  /** The phone app route to open, such as `/#/p/<project>/c/<conversation>`. */
  url: z.string().max(300),
  /** Replaces an earlier notification for the same conversation. */
  tag: z.string().max(120),
  /** Absolute unread count from the shared notification inbox. */
  unreadCount: z.number().int().nonnegative().optional(),
  /** A same-origin image path shown instead of the app icon, such as the email logo. */
  icon: z
    .string()
    .regex(/^\/[\w./-]+$/)
    .max(120)
    .optional(),
})

/** The email logo, served by the phone build from `public/`. */
export const EMAIL_PUSH_ICON = '/email-logo.png'

export type PhonePushPayload = z.infer<typeof phonePushPayloadSchema>
