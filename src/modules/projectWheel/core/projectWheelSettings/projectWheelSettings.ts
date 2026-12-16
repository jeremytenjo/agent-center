import { z } from 'zod'

import { parseAccelerator } from '../shortcutAccelerator/shortcutAccelerator'

export const DEFAULT_PROJECT_WHEEL_SETTINGS = {
  enabled: true,
  shortcut: 'Shift+Space',
  openAtLogin: false,
}

export const projectWheelSettingsSchema = z
  .object({
    enabled: z.boolean(),
    shortcut: z
      .string()
      .min(1)
      .max(64)
      .refine((value) => parseAccelerator({ accelerator: value }).accelerator !== null, {
        message: 'Invalid shortcut.',
      }),
    /** Start Agent Center hidden in the menu bar at login, so the wheel is ready. */
    openAtLogin: z.boolean().default(false),
  })
  .strict()

export type ProjectWheelSettings = z.infer<typeof projectWheelSettingsSchema>

/** The saved settings and whether the shortcut is registered right now. */
export const projectWheelStatusSchema = z.object({
  settings: projectWheelSettingsSchema,
  registered: z.boolean(),
  error: z.string().optional(),
  /** Whether this build can start at login, and why saving that failed. */
  login: z.object({ supported: z.boolean(), error: z.string().optional() }),
})

export type ProjectWheelStatus = z.infer<typeof projectWheelStatusSchema>
