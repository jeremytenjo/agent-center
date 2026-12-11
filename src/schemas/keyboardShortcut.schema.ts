import { z } from 'zod'

export const keyboardShortcutActionIds = [
  'command-bar',
  'focus-tab-browser',
  'focus-tab-terminal',
  'focus-tab-files',
  'focus-tab-source-code',
  'focus-tab-npm-scripts',
  'focus-tab-settings',
  'focus-tab-handoffs',
  'toggle-agents',
  'new-feature',
  'open-workspace',
  'project-home',
  'open-settings',
  'refresh',
  'code-inspector',
] as const

export type KeyboardShortcutActionId = (typeof keyboardShortcutActionIds)[number]

export const keyboardShortcutActionSchema = z.enum(keyboardShortcutActionIds)

/** A canonical binding such as `mod+shift+n`, or an empty string to disable it. */
export const keyboardShortcutBindingSchema = z.string().trim().max(64)

export const keyboardShortcutOverridesSchema = z
  .record(z.string(), keyboardShortcutBindingSchema)
  .superRefine((value, context) => {
    for (const key of Object.keys(value)) {
      if (!keyboardShortcutActionIds.includes(key as KeyboardShortcutActionId)) {
        context.addIssue({
          code: 'custom',
          message: `Unknown keyboard shortcut action: ${key}`,
          path: [key],
        })
      }
    }
  })

export type KeyboardShortcutOverrides = z.infer<typeof keyboardShortcutOverridesSchema>

export const keyboardShortcutsResponseSchema = z
  .object({ shortcuts: keyboardShortcutOverridesSchema })
  .strict()

export type KeyboardShortcutsResponse = z.infer<typeof keyboardShortcutsResponseSchema>
