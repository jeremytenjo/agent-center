import { z } from 'zod'

/**
 * The agent's own working checklist (Claude `TodoWrite`, Codex plan updates).
 * It is informal and per turn; feature tasks keep their own authoritative status.
 */
export const agentPlanItemSchema = z.object({
  text: z.string(),
  status: z.enum(['pending', 'in_progress', 'completed']),
  /** Present-tense label for the working line, when the provider gives one. */
  activeText: z.string().optional(),
})
export type AgentPlanItem = z.infer<typeof agentPlanItemSchema>

// Provider data is translated at the runtime boundary; unsupported events are omitted.
export const providerEventSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('message'),
    text: z.string(),
    mode: z.enum(['delta', 'replace']),
  }),
  z.object({ kind: z.literal('reasoning'), text: z.string() }),
  z.object({ kind: z.literal('plan'), items: z.array(agentPlanItemSchema) }),
  z.object({
    kind: z.literal('activity'),
    id: z.string(),
    type: z.enum(['mcpToolCall', 'commandExecution', 'fileChange', 'webSearch']),
    status: z.string().optional(),
    tool: z.string().optional(),
    server: z.string().optional(),
    arguments: z.unknown().optional(),
    result: z.unknown().optional(),
    error: z.unknown().optional(),
    command: z.string().optional(),
    cwd: z.string().optional(),
    changes: z
      .array(
        z.object({
          path: z.string(),
          kind: z.string().optional(),
          diff: z.string().optional(),
        }),
      )
      .optional(),
    query: z.string().optional(),
  }),
  z.object({
    kind: z.literal('approval'),
    id: z.string(),
    approvalKind: z.enum(['command', 'file', 'permissions', 'other']),
    title: z.string(),
    command: z.string().optional(),
    cwd: z.string().optional(),
    reason: z.string().optional(),
  }),
  z.object({
    kind: z.literal('turn'),
    status: z.enum(['running', 'completed', 'failed', 'interrupted']),
    error: z.string().optional(),
  }),
])
export type ProviderEvent = z.infer<typeof providerEventSchema>
export type ProviderActivity =
  | Extract<ProviderEvent, { kind: 'activity' }>
  | (Extract<ProviderEvent, { kind: 'reasoning' }> & { id: string })
  /** The latest plan of the turn; each update replaces the previous one. */
  | (Extract<ProviderEvent, { kind: 'plan' }> & { id: string })
  /** A complete narration block the agent wrote between tool calls. */
  | { kind: 'update'; id: string; text: string }
