import { z } from 'zod'

export const debugSectionSchema = z.enum([
  'overview',
  'project-servers',
  'agent-processes',
  'terminal-processes',
  'background-jobs',
  'network',
  'database',
  'logs',
  'worktrees',
  'app-updates',
])
export type DebugSection = z.infer<typeof debugSectionSchema>

export const debugActionSchema = z.enum([
  'start-server',
  'stop-server',
  'restart-server',
  'stop-agent',
  'stop-feature-agent',
  'restart-runtime',
  'run-job',
  'sync-email',
  'terminate-terminal',
])
export type DebugAction = z.infer<typeof debugActionSchema>

const debugFieldSchema = z.object({ label: z.string(), value: z.string() })
const debugToneSchema = z.enum(['neutral', 'good', 'warning', 'bad'])
export const debugRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string().optional(),
  tone: debugToneSchema.optional(),
  fields: z.array(debugFieldSchema),
  detail: z.string().optional(),
  actions: z.array(debugActionSchema).optional(),
})
export type DebugRow = z.infer<typeof debugRowSchema>

export const debugLogSchema = z.object({
  source: z.string(),
  level: z.enum(['info', 'warning', 'error']),
  message: z.string(),
  at: z.string().optional(),
})
export type DebugLog = z.infer<typeof debugLogSchema>

export const debugViewSchema = z.object({
  section: debugSectionSchema,
  project: z.string(),
  sampledAt: z.string(),
  rows: z.array(debugRowSchema),
  logs: z.array(debugLogSchema).optional(),
})
export type DebugView = z.infer<typeof debugViewSchema>

export const debugProjectListSchema = z.object({
  projects: z.array(
    z.object({ id: z.string(), name: z.string(), port: z.number().int().positive() }),
  ),
})
export const debugActionRequestSchema = z
  .object({ action: debugActionSchema, id: z.string().min(1).max(240) })
  .strict()
