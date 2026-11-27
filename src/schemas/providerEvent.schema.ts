import { z } from 'zod'

// Provider data is translated at the runtime boundary; unsupported events are omitted.
export const providerEventSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('message'),
    text: z.string(),
    mode: z.enum(['delta', 'replace']),
  }),
  z.object({ kind: z.literal('reasoning'), text: z.string() }),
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
  /** A complete narration block the agent wrote between tool calls. */
  | { kind: 'update'; id: string; text: string }
