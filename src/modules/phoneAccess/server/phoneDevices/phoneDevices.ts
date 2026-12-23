import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { z } from 'zod'

import {
  phonePushSubscriptionSchema,
  type PhonePushSubscription,
} from '../../core/phonePushSubscription/phonePushSubscription'
import { type PhoneDeviceView } from '../../core/phoneAccessSettings/phoneAccessSettings'

const storedDeviceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  /** SHA-256 of the device token. The token itself lives only in the phone's cookie. */
  tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.string(),
  lastSeenAt: z.string().optional(),
  /** Where to send this phone's notifications, once it turned them on. */
  push: phonePushSubscriptionSchema.optional(),
})

const storeSchema = z.object({ devices: z.array(storedDeviceSchema).max(50) })

type StoredDevice = z.infer<typeof storedDeviceSchema>

/** Seen-at writes are throttled so every proxied request does not rewrite the file. */
const SEEN_WRITE_INTERVAL_MS = 5 * 60_000

const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex')

const sameHash = (left: string, right: string): boolean =>
  left.length === right.length &&
  timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'))

function readStore(props: { file: string }): { devices: StoredDevice[] } {
  try {
    const parsed = storeSchema.safeParse(JSON.parse(readFileSync(props.file, 'utf8')))
    if (parsed.success) return { devices: parsed.data.devices }
  } catch {
    /* A missing or unreadable file means no paired phones. */
  }
  return { devices: [] }
}

function writeStore(props: { file: string; devices: StoredDevice[] }): void {
  mkdirSync(dirname(props.file), { recursive: true, mode: 0o700 })
  const temporary = `${props.file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify({ devices: props.devices }, null, 2)}\n`, {
    mode: 0o600,
  })
  chmodSync(temporary, 0o600)
  renameSync(temporary, props.file)
}

const view = (device: StoredDevice): PhoneDeviceView => ({
  id: device.id,
  name: device.name,
  createdAt: device.createdAt,
  ...(device.lastSeenAt ? { lastSeenAt: device.lastSeenAt } : {}),
  ...(device.push ? { push: true } : {}),
})

/**
 * The phones paired with Agent Center. Each one holds a random token; the
 * store keeps only its hash, so reading the file does not let anyone act as
 * a phone. Revoking a device deletes its hash.
 */
export function createPhoneDevices(props: { file: string; now?: () => Date }) {
  const now = props.now ?? (() => new Date())
  return {
    list(): { devices: PhoneDeviceView[] } {
      return { devices: readStore(props).devices.map(view) }
    },
    /** Adds a device and returns its token, which is shown to the phone once. */
    add(input: { name: string }): { device: PhoneDeviceView; token: string } {
      const token = randomBytes(32).toString('base64url')
      const device: StoredDevice = {
        id: randomUUID(),
        name: input.name.trim().slice(0, 80) || 'Phone',
        tokenHash: hashToken(token),
        createdAt: now().toISOString(),
      }
      const { devices } = readStore(props)
      writeStore({ file: props.file, devices: [...devices, device].slice(-50) })
      return { device: view(device), token }
    },
    /** The device a token belongs to, or null. Records when the device was last seen. */
    verify(input: { token: string | undefined }): { device: PhoneDeviceView | null } {
      if (!input.token || input.token.length > 200) return { device: null }
      const hash = hashToken(input.token)
      const { devices } = readStore(props)
      const match = devices.find((device) => sameHash(device.tokenHash, hash))
      if (!match) return { device: null }
      const seen = now()
      const last = match.lastSeenAt ? Date.parse(match.lastSeenAt) : 0
      if (seen.getTime() - last > SEEN_WRITE_INTERVAL_MS) {
        match.lastSeenAt = seen.toISOString()
        writeStore({ file: props.file, devices })
      }
      return { device: view(match) }
    },
    /** Saves or clears a device's push subscription. */
    setPush(input: { id: string; subscription: PhonePushSubscription | null }): {
      saved: boolean
    } {
      const { devices } = readStore(props)
      const device = devices.find((item) => item.id === input.id)
      if (!device) return { saved: false }
      if (input.subscription) device.push = input.subscription
      else delete device.push
      writeStore({ file: props.file, devices })
      return { saved: true }
    },
    /** Every device that turned on notifications, with its subscription. */
    pushTargets(): { targets: { id: string; subscription: PhonePushSubscription }[] } {
      return {
        targets: readStore(props).devices.flatMap((device) =>
          device.push ? [{ id: device.id, subscription: device.push }] : [],
        ),
      }
    },
    revoke(input: { id: string }): { revoked: boolean } {
      const { devices } = readStore(props)
      const kept = devices.filter((device) => device.id !== input.id)
      if (kept.length === devices.length) return { revoked: false }
      writeStore({ file: props.file, devices: kept })
      return { revoked: true }
    },
  }
}

export type PhoneDevices = ReturnType<typeof createPhoneDevices>
