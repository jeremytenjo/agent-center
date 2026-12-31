import { z } from 'zod'

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm.')
export const contentSchedulingSchema = z.strictObject({
  enabled: z.boolean(),
  postingTimes: z
    .array(clockTime)
    .min(1)
    .max(24)
    .refine(
      (times) => new Set(times).size === times.length,
      'Posting times must be distinct.',
    ),
  generationTime: clockTime,
  timeZone: z
    .string()
    .min(1)
    .max(100)
    .refine((timeZone) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone })
        return true
      } catch {
        return false
      }
    }, 'Choose a valid time zone.'),
})
export const contentSchedulingOverridesSchema = contentSchedulingSchema.partial()
export type ContentScheduling = z.output<typeof contentSchedulingSchema>
export type ContentSchedulingOverrides = z.output<typeof contentSchedulingOverridesSchema>
export const DEFAULT_CONTENT_SCHEDULING: ContentScheduling = {
  enabled: false,
  postingTimes: ['09:00', '13:00', '18:00'],
  // Late evening, so each night's drafts fill the next day's posting times.
  generationTime: '23:30',
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
}
export const dailyContentRunSchema = z.strictObject({
  day: z.string(),
  at: z.string(),
  status: z.enum(['started', 'failed', 'skipped']),
  conversationIds: z.array(z.string()),
  error: z.string().optional(),
})
export const contentSchedulingViewSchema = z.strictObject({
  defaults: contentSchedulingSchema,
  overrides: contentSchedulingOverridesSchema,
  effective: contentSchedulingSchema,
  nextAt: z.string().nullable(),
  lastRun: dailyContentRunSchema.nullable(),
})
