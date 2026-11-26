import { z } from 'zod'

/**
 * A process that belongs to a project terminal. `running` has an attached
 * client, `detached` is still alive without one (a screen session survives the
 * app closing), and `terminated` was ended from the Debug page.
 */
export const terminalProcessStatusSchema = z.enum(['running', 'detached', 'terminated'])

export const terminalProcessKindSchema = z.enum(['terminal', 'script', 'preview'])

export const terminalProcessSchema = z
  .object({
    /** The terminal session id: `<panel id>@<workspace id>`. */
    id: z.string().min(1).max(220),
    workspaceId: z.string().min(1).max(80),
    workspaceName: z.string().min(1).max(120),
    /** What the tab is running, for display. */
    title: z.string().min(1).max(160),
    kind: terminalProcessKindSchema,
    status: terminalProcessStatusSchema,
    pid: z.number().int().positive().nullable(),
    clients: z.number().int().min(0).max(100),
    startedAt: z.string().max(40).nullable(),
    terminatedAt: z.string().max(40).nullable(),
  })
  .strict()

export const terminalProcessesViewSchema = z
  .object({
    /** False when the server that answers has no terminal plugin. */
    available: z.boolean(),
    /** The project checkout this server runs, so Debug says which one it inspects. */
    project: z
      .object({
        name: z.string().min(1).max(120),
        root: z.string().min(1).max(1000),
      })
      .strict(),
    processes: z.array(terminalProcessSchema).max(200),
  })
  .strict()

export const terminateTerminalProcessSchema = z
  .object({ sessionId: z.string().min(1).max(220) })
  .strict()

export type TerminalProcessStatus = z.infer<typeof terminalProcessStatusSchema>
export type TerminalProcessKind = z.infer<typeof terminalProcessKindSchema>
export type TerminalProcess = z.infer<typeof terminalProcessSchema>
export type TerminalProcessesView = z.infer<typeof terminalProcessesViewSchema>
