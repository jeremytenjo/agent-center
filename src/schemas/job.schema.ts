import { z } from 'zod'

/** A job id: its folder name, lowercase kebab-case. */
export const jobIdSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'Use lowercase letters, digits and dashes.')

/** A habit is given to every conversation while its job is on, so it stays short. */
export const JOB_HABIT_MAX_BYTES = 800

/** The front matter of a `JOB.md`. */
export const jobFrontMatterSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    icon: z.string().trim().min(1).max(16),
    description: z.string().trim().min(1).max(400),
    by: z.string().trim().min(1).max(80).optional(),
    when: z.string().trim().min(1).max(120).optional(),
    color: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Use a #rrggbb colour.')
      .optional(),
  })
  .strict()

export const jobExampleSchema = z.object({
  title: z.string().optional(),
  you: z.string().optional(),
  body: z.string(),
  card: z.string().optional(),
  options: z.array(z.string()),
})

export const jobSetupItemSchema = z.object({
  label: z.string(),
  text: z.string(),
})

export const jobSourceSchema = z.enum(['built-in', 'custom'])

/** A parsed job definition. */
export const jobSchema = jobFrontMatterSchema.extend({
  id: jobIdSchema,
  source: jobSourceSchema,
  /** Set when a custom job replaces the built-in with the same id. */
  overridesBuiltIn: z.boolean().optional(),
  /** The job file a custom job was read from, relative to the global root. */
  file: z.string().optional(),
  about: z.string().optional(),
  adds: z.array(jobSetupItemSchema),
  examples: z.array(jobExampleSchema),
  setup: z.string().optional(),
  eachRun: z.string().optional(),
  habit: z.string().optional(),
  /** The full Markdown, which Personal Assistant reads during setup. */
  markdown: z.string(),
})

/**
 * One schedule Personal Assistant declares in the job's work folder
 * (`schedules.json`). Agent Center owns pausing and run history; the assistant
 * owns what runs and when.
 */
export const jobScheduleSchema = z
  .object({
    id: jobIdSchema,
    title: z.string().trim().min(1).max(120),
    /** Five-field cron in the Mac's local time: minute hour day-of-month month day-of-week. */
    cron: z.string().trim().min(1).max(120),
    /** The first message of each run. Defaults to reading TASK.md. */
    message: z.string().trim().min(1).max(4_000).optional(),
  })
  .strict()

export const jobSchedulesFileSchema = z
  .object({
    schedules: z.array(jobScheduleSchema).max(10),
  })
  .strict()

/** What Agent Center keeps for an added job. */
export const jobInstallSchema = z
  .object({
    on: z.boolean(),
    addedAt: z.string(),
    /** When it was last switched on; schedules never catch up runs from before. */
    onSince: z.string(),
    setupConversationId: z.string().min(1).max(200).optional(),
    /** The habit wording the person switched on, with the name agents see it under. */
    habit: z.object({ name: z.string(), text: z.string() }).strict().optional(),
  })
  .strict()

export const jobRunRecordSchema = z
  .object({
    jobId: jobIdSchema,
    scheduleId: jobIdSchema.optional(),
    conversationId: z.string().min(1).max(200).optional(),
    at: z.string(),
    /** `skipped`: came due while closed. `failed`: failed to start. */
    outcome: z.enum(['started', 'skipped', 'failed']),
    error: z.string().max(500).optional(),
  })
  .strict()

/** `.agent-center/jobs.json`: local state, never committed. */
export const jobStateFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** Set once built-in jobs have been seeded as added by default. */
    seededDefaults: z.boolean().optional(),
    jobs: z.record(jobIdSchema, jobInstallSchema),
    /** Per schedule (`<job>:<schedule>`): when it last fired or was skipped. */
    schedules: z.record(z.string(), z.object({ lastRunAt: z.string() }).strict()),
    runs: z.array(jobRunRecordSchema).max(1_000),
  })
  .strict()

export const jobStateSchema = z.enum(['add', 'settingUp', 'on', 'off'])

export const jobScheduleViewSchema = jobScheduleSchema.extend({
  paused: z.boolean(),
  nextRunAt: z.string().optional(),
  lastRunAt: z.string().optional(),
})

export const jobRunViewSchema = z.object({
  conversationId: z.string().optional(),
  title: z.string(),
  at: z.string(),
  outcome: z.enum(['started', 'skipped', 'failed']),
  error: z.string().optional(),
  needsYou: z.boolean(),
  working: z.boolean(),
})

export const jobSummarySchema = z.object({
  id: jobIdSchema,
  name: z.string(),
  icon: z.string(),
  description: z.string(),
  by: z.string().optional(),
  when: z.string().optional(),
  color: z.string().optional(),
  source: jobSourceSchema,
  overridesBuiltIn: z.boolean().optional(),
  state: jobStateSchema,
  kind: z.enum(['scheduled', 'habit']),
  /** The habit's wording, which switching the job on agrees to. */
  habit: z.string().optional(),
  /** True when the job's habit text changed since the person last switched it on. */
  habitChanged: z.boolean().optional(),
  setupConversationId: z.string().optional(),
  runsIn30Days: z.number(),
  neededYouIn30Days: z.number(),
  nextRunAt: z.string().optional(),
  /** Why the job's schedules could not be read, when they could not. */
  problem: z.string().optional(),
})

export const jobDetailSchema = jobSummarySchema.extend({
  about: z.string().optional(),
  adds: z.array(jobSetupItemSchema),
  examples: z.array(jobExampleSchema),
  /** The habit wording agents are told now, when it differs from the file. */
  habitSwitchedOn: z.string().optional(),
  file: z.string().optional(),
  workFolder: z.string().optional(),
  schedules: z.array(jobScheduleViewSchema),
  runs: z.array(jobRunViewSchema),
})

export const jobListResponseSchema = z.object({
  jobs: z.array(jobSummarySchema),
  errors: z.array(z.object({ file: z.string(), message: z.string() })),
})

export const jobDetailResponseSchema = z.object({ job: jobDetailSchema })

export type JobFrontMatter = z.infer<typeof jobFrontMatterSchema>
export type Job = z.infer<typeof jobSchema>
export type JobExample = z.infer<typeof jobExampleSchema>
export type JobSetupItem = z.infer<typeof jobSetupItemSchema>
export type JobSchedule = z.infer<typeof jobScheduleSchema>
export type JobInstall = z.infer<typeof jobInstallSchema>
export type JobRunRecord = z.infer<typeof jobRunRecordSchema>
export type JobStateFile = z.infer<typeof jobStateFileSchema>
export type JobState = z.infer<typeof jobStateSchema>
export type JobSummary = z.infer<typeof jobSummarySchema>
export type JobDetail = z.infer<typeof jobDetailSchema>
export type JobScheduleView = z.infer<typeof jobScheduleViewSchema>
export type JobRunView = z.infer<typeof jobRunViewSchema>
export type JobListResponse = z.infer<typeof jobListResponseSchema>
