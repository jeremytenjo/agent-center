import { z } from 'zod'

/** The saved keep-awake choice, kept with the Agent Center global settings. */
export const keepAwakeSettingsSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict()
export type KeepAwakeSettings = z.infer<typeof keepAwakeSettingsSchema>

/** What `pmset -g assertions` said about Agent Center's sleep assertion. */
export const keepAwakeValidationSchema = z
  .object({
    ok: z.boolean(),
    message: z.string(),
  })
  .strict()
export type KeepAwakeValidation = z.infer<typeof keepAwakeValidationSchema>

export const keepAwakeStatusSchema = z
  .object({
    settings: keepAwakeSettingsSchema,
    /** Whether Agent Center is holding the Mac awake right now. */
    active: z.boolean(),
    /** Set after enabling or Validate: whether macOS lists the assertion. */
    validation: keepAwakeValidationSchema.optional(),
  })
  .strict()
export type KeepAwakeStatus = z.infer<typeof keepAwakeStatusSchema>
