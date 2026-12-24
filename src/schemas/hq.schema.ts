import { z } from 'zod'

/** Top-level folders of `hq/` that hold something other than pages. */
export const HQ_RESERVED_FOLDERS = ['journal', 'assets', 'charts', 'dashboards'] as const

const slug = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,79}$/, 'Use lowercase letters, digits and dashes.')

/**
 * A page id is its path under `hq/` without `.md`, such as `roadmap/q1` or
 * `journal/2026/12/2026-12-18-standup`. Segments are slugs, at most 8 deep.
 */
export const hqPageIdSchema = z
  .string()
  .max(400)
  .refine(
    (value) => {
      const segments = value.split('/')
      return (
        segments.length <= 8 &&
        segments.every((segment) => slug.safeParse(segment).success)
      )
    },
    { message: 'A page id is slugs joined by "/", such as roadmap/q1.' },
  )

export const hqEntryKindSchema = z.enum([
  'standup',
  'brief',
  'retro',
  'step-back',
  'note',
])
export type HqEntryKind = z.infer<typeof hqEntryKindSchema>

/** Front matter a page may carry; unknown keys are kept on save. */
export const hqPageFrontMatterSchema = z
  .object({
    title: z.string().max(200).optional(),
    icon: z.string().max(16).optional(),
    kind: hqEntryKindSchema.optional(),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    job: z.string().max(64).optional(),
    /** Set on a page the person marked important; the HQ tab counts them. */
    important: z.boolean().optional(),
  })
  .passthrough()
export type HqPageFrontMatter = z.infer<typeof hqPageFrontMatterSchema>

export type HqPageSummary = {
  id: string
  title: string
  icon?: string
  isFolder?: boolean
  important?: boolean
  children: HqPageSummary[]
}

export type HqPage = {
  id: string
  /** Project-relative POSIX path of the page file. */
  file: string
  title: string
  icon?: string
  kind?: HqEntryKind
  date?: string
  job?: string
  body: string
  /** Content hash; a save with an older one is refused. */
  revision: string
}

export type HqEntrySummary = {
  id: string
  title: string
  kind: HqEntryKind
  date: string
  job?: string
}

export const hqPageWriteSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    icon: z.string().max(16).optional(),
    body: z.string().max(1024 * 1024),
    /** The revision the edit started from; omitted when creating. */
    revision: z.string().max(80).optional(),
  })
  .strict()

export const hqPageImportantSchema = z.object({ important: z.boolean() }).strict()

export const hqPageRenameSchema = z
  .object({ title: z.string().trim().min(1).max(200) })
  .strict()

export const hqPageCreateSchema = z
  .object({
    parentId: hqPageIdSchema.optional(),
    title: z.string().trim().min(1).max(200),
    body: z
      .string()
      .max(1024 * 1024)
      .optional(),
  })
  .strict()

export const hqFolderCreateSchema = z
  .object({
    parentId: hqPageIdSchema.optional(),
    title: z.string().trim().min(1).max(200),
  })
  .strict()

export const hqPageMoveSchema = z
  .object({
    /** Sibling ids in their new order under the same parent. */
    order: z.array(hqPageIdSchema).max(500),
  })
  .strict()

export const hqEntryWriteSchema = z
  .object({
    kind: hqEntryKindSchema,
    title: z.string().trim().min(1).max(200),
    markdown: z.string().max(512 * 1024),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    job: z.string().max(64).optional(),
  })
  .strict()

export const hqChartTypeSchema = z.enum(['line', 'area', 'bar', 'pie', 'number', 'table'])

/** A chart is data, never code: a HogQL query and how to draw its columns. */
export const hqChartSpecSchema = z
  .object({
    id: slug,
    title: z.string().trim().min(1).max(120),
    description: z.string().max(400).optional(),
    query: z.string().trim().min(1).max(8_000),
    chart: z
      .object({
        type: hqChartTypeSchema,
        /** The column for the x axis or the pie labels. */
        x: z.string().max(80).optional(),
        /** Value columns; the first is used by `number` and `pie`. */
        y: z.array(z.string().max(80)).max(8).optional(),
      })
      .strict(),
  })
  .strict()
export type HqChartSpec = z.infer<typeof hqChartSpecSchema>

export const hqDashboardSchema = z
  .object({
    widgets: z
      .array(
        z
          .object({
            chartId: slug,
            size: z.enum(['sm', 'md', 'lg']).default('md'),
          })
          .strict(),
      )
      .max(60),
  })
  .strict()
export type HqDashboard = z.infer<typeof hqDashboardSchema>

export const hqPosthogSettingsSchema = z
  .object({
    host: z
      .string()
      .url()
      .refine((value) => value.startsWith('https://'), 'Use an https:// host.'),
    projectId: z.string().regex(/^\d{1,12}$/, 'Use the numeric PostHog project id.'),
  })
  .strict()
export type HqPosthogSettings = z.infer<typeof hqPosthogSettingsSchema>

/** `hq/hq.json`: page order per folder and analytics settings. */
export const hqIndexSchema = z
  .object({
    order: z.record(z.string(), z.array(z.string())).default({}),
    posthog: hqPosthogSettingsSchema.optional(),
  })
  .passthrough()
export type HqIndex = z.infer<typeof hqIndexSchema>

export type HqQueryResult = {
  columns: string[]
  rows: unknown[][]
  truncated: boolean
}
