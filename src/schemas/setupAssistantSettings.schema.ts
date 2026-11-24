import { z } from 'zod'

export const setupAssistantSettingsSchema = z
  .object({ visible: z.boolean().nullable() })
  .strict()
export type SetupAssistantSettings = z.infer<typeof setupAssistantSettingsSchema>
