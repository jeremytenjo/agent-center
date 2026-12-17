import { z } from 'zod'

export const DEFAULT_PHONE_ACCESS_SETTINGS = { enabled: false }

export const phoneAccessSettingsSchema = z
  .object({
    /** Serve the phone app over `tailscale serve`. Off until the person turns it on. */
    enabled: z.boolean(),
  })
  .strict()

export type PhoneAccessSettings = z.infer<typeof phoneAccessSettingsSchema>

export const phoneDeviceViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  lastSeenAt: z.string().optional(),
  /** The phone turned on notifications. */
  push: z.boolean().optional(),
})

export type PhoneDeviceView = z.infer<typeof phoneDeviceViewSchema>

/** What the desktop settings card shows: the switch, the address, and the paired phones. */
export const phoneAccessStatusSchema = z.object({
  settings: phoneAccessSettingsSchema,
  /** The gateway is listening on its loopback port. */
  listening: z.boolean(),
  tailscale: z.object({
    state: z.enum(['missing', 'stopped', 'running', 'error']),
    /** The HTTPS address phones open, once `tailscale serve` is in front of the gateway. */
    url: z.string().optional(),
    message: z.string().optional(),
  }),
  error: z.string().optional(),
  devices: z.array(phoneDeviceViewSchema),
})

export type PhoneAccessStatus = z.infer<typeof phoneAccessStatusSchema>

export const phonePairingSchema = z.object({
  url: z.string(),
  expiresAt: z.string(),
})

export type PhonePairing = z.infer<typeof phonePairingSchema>
