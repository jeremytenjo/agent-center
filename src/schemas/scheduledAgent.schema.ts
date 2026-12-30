import { z } from 'zod'

import { agentConversationIdSchema } from './agentType.schema'

/** A Scheduled agent's name and id: its folder under `scheduled-agents/`. */
export const scheduledAgentIdSchema = z
  .string()
  .trim()
  .regex(
    /^[a-z0-9][a-z0-9-]{0,63}$/,
    'Scheduled agent names are lowercase letters, numbers and dashes.',
  )

/**
 * What a Scheduled agent declares in its folder (`schedule.json`): when it
 * runs, and whether it is paused on every Mac. Run history stays local.
 */
export const scheduledAgentScheduleSchema = z
  .object({
    /** How the person would say it, such as "Weekdays at 9:00". */
    title: z.string().trim().min(1).max(120),
    /** Five-field cron in the Mac's local time: minute hour day-of-month month day-of-week. */
    cron: z.string().trim().min(1).max(120),
    /** The first message of each run. Defaults to reading TASK.md. */
    message: z.string().trim().min(1).max(4_000).optional(),
    /** Committed with the schedule, so pausing stops the agent on every Mac. */
    paused: z.boolean().optional(),
  })
  .strict()

export type ScheduledAgentSchedule = z.infer<typeof scheduledAgentScheduleSchema>

/** What Agent Center keeps on this Mac about one Scheduled agent. */
export const scheduledAgentRecordSchema = z
  .object({
    /** Legacy: pausing is `paused` in schedule.json now; the settings migration moves it. */
    paused: z.boolean().optional(),
    /** Schedules count from here: first seen, or last resumed. Never catches up before it. */
    countsFrom: z.string().optional(),
    lastRunAt: z.string().optional(),
  })
  .strict()

export const scheduledAgentRunSchema = z
  .object({
    agentId: scheduledAgentIdSchema,
    conversationId: agentConversationIdSchema.optional(),
    at: z.string(),
    /** `skipped`: came due while Agent Center was closed. `failed`: failed to start. */
    outcome: z.enum(['started', 'skipped', 'failed']),
    error: z.string().max(500).optional(),
  })
  .strict()

export type ScheduledAgentRun = z.infer<typeof scheduledAgentRunSchema>

/** `scheduled-agents.json` in the project's app data folder: local state, never committed. */
export const scheduledAgentStateFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    agents: z.record(scheduledAgentIdSchema, scheduledAgentRecordSchema),
    runs: z.array(scheduledAgentRunSchema),
  })
  .strict()

export type ScheduledAgentStateFile = z.infer<typeof scheduledAgentStateFileSchema>

/** `GET /api/scheduled-agents/:id`: the schedule strip in a Scheduled conversation. */
export const scheduledAgentViewSchema = z
  .object({
    id: scheduledAgentIdSchema,
    /** The tracked folder, relative to the project. */
    folder: z.string(),
    /** `waiting`: no schedule.json yet. `invalid`: one that doesn't parse. */
    state: z.enum(['waiting', 'invalid', 'on', 'paused']),
    problem: z.string().optional(),
    schedule: scheduledAgentScheduleSchema.optional(),
    nextAt: z.string().optional(),
    runs: z.array(scheduledAgentRunSchema),
  })
  .strict()

export type ScheduledAgentView = z.infer<typeof scheduledAgentViewSchema>

/** `GET /api/scheduled-agents`: every Scheduled agent with a schedule.json, by name. */
export const scheduledAgentListSchema = z
  .object({ agents: z.array(scheduledAgentViewSchema) })
  .strict()

export type ScheduledAgentList = z.infer<typeof scheduledAgentListSchema>

/** `GET /api/scheduled-agents/:id/task`: its TASK.md, or null without one. */
export const scheduledAgentTaskSchema = z.object({ task: z.string().nullable() }).strict()
