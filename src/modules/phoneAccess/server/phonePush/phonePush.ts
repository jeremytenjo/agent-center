import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { generateVAPIDKeys, sendNotification } from 'web-push'
import { z } from 'zod'

import type {
  PhonePushPayload,
  PhonePushSubscription,
} from '../../core/phonePushSubscription/phonePushSubscription'

const keysSchema = z.object({
  publicKey: z.string().min(1),
  privateKey: z.string().min(1),
})

export type PhonePushKeys = z.infer<typeof keysSchema>

/** Keep the original fields for already installed workers; newer Apple web
 * apps can render the notification and badge directly from this payload. */
export function phonePushMessage(props: { payload: PhonePushPayload; subject: string }) {
  const { payload } = props
  const origin = new URL(props.subject).origin
  const requested = new URL(payload.url, origin)
  const navigate = requested.origin === origin ? requested.href : `${origin}/`
  return {
    ...payload,
    web_push: 8030,
    notification: {
      title: payload.title,
      body: payload.body,
      tag: payload.tag,
      navigate,
      // An email push shows the email logo; anything else shows the app icon.
      icon: `${origin}${payload.icon ?? '/icon-192.png'}`,
      ...(payload.unreadCount === undefined
        ? {}
        : { app_badge: String(payload.unreadCount) }),
    },
  }
}

/**
 * The VAPID key pair that signs Agent Center's pushes, created on first use.
 * Phones subscribe with the public key, so replacing the pair would silence
 * every subscribed phone until it turns notifications on again.
 */
export function readPhonePushKeys(props: { file: string }): { keys: PhonePushKeys } {
  try {
    const parsed = keysSchema.safeParse(JSON.parse(readFileSync(props.file, 'utf8')))
    if (parsed.success) return { keys: parsed.data }
  } catch {
    /* Missing: create a pair below. */
  }
  const keys = generateVAPIDKeys()
  mkdirSync(dirname(props.file), { recursive: true, mode: 0o700 })
  const temporary = `${props.file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(keys, null, 2)}\n`, { mode: 0o600 })
  chmodSync(temporary, 0o600)
  renameSync(temporary, props.file)
  return { keys }
}

/**
 * Sends one push. The payload is encrypted for the phone (RFC 8291), so the
 * push service only relays it. `gone` means the phone dropped the
 * subscription and it should be forgotten.
 */
export async function sendPhonePush(props: {
  subscription: PhonePushSubscription
  payload: PhonePushPayload
  keys: PhonePushKeys
  /** The VAPID contact, an https URL; Apple refuses other forms. */
  subject: string
}): Promise<{ sent: boolean; gone: boolean; error?: string }> {
  try {
    await sendNotification(
      {
        endpoint: props.subscription.endpoint,
        keys: props.subscription.keys,
      },
      JSON.stringify(
        phonePushMessage({ payload: props.payload, subject: props.subject }),
      ),
      {
        vapidDetails: {
          subject: props.subject,
          publicKey: props.keys.publicKey,
          privateKey: props.keys.privateKey,
        },
        TTL: 60 * 60,
        urgency: 'high',
        timeout: 10_000,
      },
    )
    return { sent: true, gone: false }
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode
    return {
      sent: false,
      gone: status === 404 || status === 410,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
