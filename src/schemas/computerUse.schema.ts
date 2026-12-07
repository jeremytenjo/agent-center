import { z } from 'zod'

/** The saved computer use choice, kept with the Agent Center global settings. */
export const computerUseSettingsSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict()
export type ComputerUseSettings = z.infer<typeof computerUseSettingsSchema>

export const computerUseStatusSchema = z
  .object({
    /** False outside the desktop app, where there is no global settings root. */
    available: z.boolean(),
    /** Whether the computer use runtime ships for this platform. */
    installed: z.boolean(),
    enabled: z.boolean(),
  })
  .strict()
export type ComputerUseStatus = z.infer<typeof computerUseStatusSchema>

export const updateComputerUseSchema = computerUseSettingsSchema
