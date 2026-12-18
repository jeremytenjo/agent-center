import { z } from 'zod'

/** A recipe id: its folder name, lowercase kebab-case. */
export const recipeIdSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'Use lowercase letters, digits and dashes.')

/** A habit is given to every conversation while its recipe is on, so it stays short. */
export const RECIPE_HABIT_MAX_BYTES = 800

/** The front matter of a `RECIPE.md`. */
export const recipeFrontMatterSchema = z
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

export const recipeExampleSchema = z.object({
  title: z.string().optional(),
  you: z.string().optional(),
  body: z.string(),
  card: z.string().optional(),
  options: z.array(z.string()),
})

export const recipeSetupItemSchema = z.object({
  label: z.string(),
  text: z.string(),
})

export const recipeSourceSchema = z.enum(['built-in', 'project'])

/** A parsed recipe definition. */
export const recipeSchema = recipeFrontMatterSchema.extend({
  id: recipeIdSchema,
  source: recipeSourceSchema,
  /** Set when a project recipe replaces the built-in with the same id. */
  overridesBuiltIn: z.boolean().optional(),
  /** The recipe file a project recipe was read from, relative to the project root. */
  file: z.string().optional(),
  about: z.string().optional(),
  adds: z.array(recipeSetupItemSchema),
  examples: z.array(recipeExampleSchema),
  setup: z.string().optional(),
  eachRun: z.string().optional(),
  habit: z.string().optional(),
  /** The full Markdown, which the setup agent reads. */
  markdown: z.string(),
})

/**
 * One schedule the setup agent declares in the recipe's work folder
 * (`schedules.json`). Agent Center owns pausing and run history; the agent
 * owns what runs and when.
 */
export const recipeScheduleSchema = z
  .object({
    id: recipeIdSchema,
    title: z.string().trim().min(1).max(120),
    /** Five-field cron in the Mac's local time: minute hour day-of-month month day-of-week. */
    cron: z.string().trim().min(1).max(120),
    /** The first message of each run. Defaults to reading TASK.md. */
    message: z.string().trim().min(1).max(4_000).optional(),
  })
  .strict()

export const recipeSchedulesFileSchema = z
  .object({
    schedules: z.array(recipeScheduleSchema).max(10),
  })
  .strict()

/** What Agent Center keeps for a recipe the project added. */
export const recipeInstallSchema = z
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

export const recipeRunRecordSchema = z
  .object({
    recipeId: recipeIdSchema,
    scheduleId: recipeIdSchema.optional(),
    conversationId: z.string().min(1).max(200).optional(),
    at: z.string(),
    /** `skipped`: came due while closed. `failed`: failed to start. */
    outcome: z.enum(['started', 'skipped', 'failed']),
    error: z.string().max(500).optional(),
  })
  .strict()

/** `.agent-center/recipes.json`: local state, never committed. */
export const recipeStateFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    recipes: z.record(recipeIdSchema, recipeInstallSchema),
    /** Per schedule (`<recipe>:<schedule>`): when it last fired or was skipped. */
    schedules: z.record(z.string(), z.object({ lastRunAt: z.string() }).strict()),
    runs: z.array(recipeRunRecordSchema).max(1_000),
  })
  .strict()

export const recipeStateSchema = z.enum(['add', 'settingUp', 'on', 'off'])

export const recipeScheduleViewSchema = recipeScheduleSchema.extend({
  paused: z.boolean(),
  nextRunAt: z.string().optional(),
  lastRunAt: z.string().optional(),
})

export const recipeRunViewSchema = z.object({
  conversationId: z.string().optional(),
  title: z.string(),
  at: z.string(),
  outcome: z.enum(['started', 'skipped', 'failed']),
  error: z.string().optional(),
  needsYou: z.boolean(),
  working: z.boolean(),
})

export const recipeSummarySchema = z.object({
  id: recipeIdSchema,
  name: z.string(),
  icon: z.string(),
  description: z.string(),
  by: z.string().optional(),
  when: z.string().optional(),
  color: z.string().optional(),
  source: recipeSourceSchema,
  overridesBuiltIn: z.boolean().optional(),
  state: recipeStateSchema,
  kind: z.enum(['scheduled', 'habit']),
  /** The habit's wording, which switching the recipe on agrees to. */
  habit: z.string().optional(),
  /** True when the recipe's habit text changed since the person last switched it on. */
  habitChanged: z.boolean().optional(),
  setupConversationId: z.string().optional(),
  runsIn30Days: z.number(),
  neededYouIn30Days: z.number(),
  nextRunAt: z.string().optional(),
  /** Why the recipe's schedules could not be read, when they could not. */
  problem: z.string().optional(),
})

export const recipeDetailSchema = recipeSummarySchema.extend({
  about: z.string().optional(),
  adds: z.array(recipeSetupItemSchema),
  examples: z.array(recipeExampleSchema),
  /** The habit wording agents are told now, when it differs from the file. */
  habitSwitchedOn: z.string().optional(),
  file: z.string().optional(),
  workFolder: z.string().optional(),
  schedules: z.array(recipeScheduleViewSchema),
  runs: z.array(recipeRunViewSchema),
})

export const recipeListResponseSchema = z.object({
  recipes: z.array(recipeSummarySchema),
  errors: z.array(z.object({ file: z.string(), message: z.string() })),
})

export const recipeDetailResponseSchema = z.object({ recipe: recipeDetailSchema })

export type RecipeFrontMatter = z.infer<typeof recipeFrontMatterSchema>
export type Recipe = z.infer<typeof recipeSchema>
export type RecipeExample = z.infer<typeof recipeExampleSchema>
export type RecipeSetupItem = z.infer<typeof recipeSetupItemSchema>
export type RecipeSchedule = z.infer<typeof recipeScheduleSchema>
export type RecipeInstall = z.infer<typeof recipeInstallSchema>
export type RecipeRunRecord = z.infer<typeof recipeRunRecordSchema>
export type RecipeStateFile = z.infer<typeof recipeStateFileSchema>
export type RecipeState = z.infer<typeof recipeStateSchema>
export type RecipeSummary = z.infer<typeof recipeSummarySchema>
export type RecipeDetail = z.infer<typeof recipeDetailSchema>
export type RecipeScheduleView = z.infer<typeof recipeScheduleViewSchema>
export type RecipeRunView = z.infer<typeof recipeRunViewSchema>
export type RecipeListResponse = z.infer<typeof recipeListResponseSchema>
