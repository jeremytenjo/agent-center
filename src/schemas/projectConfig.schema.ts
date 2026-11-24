import { z } from 'zod'

/**
 * Project configuration is authored as a declarative object in
 * `agent-center.config.ts`. It is statically parsed and never executed, so
 * every value here must be serializable data.
 */
export const projectConfigSchema = z
  .object({
    preview: z
      .object({
        script: z.string().trim().min(1).max(64).optional(),
        npmScript: z.string().trim().min(1).max(64).optional(),
        command: z.string().trim().min(1).max(256).optional(),
        args: z.array(z.string().max(2048)).max(64).optional(),
        envFile: z.string().trim().min(1).max(1024).optional(),
        env: z.record(z.string().min(1).max(256), z.string().max(8192)).optional(),
      })
      .strict()
      .refine((value) => (value.command === undefined) === (value.args === undefined), {
        message: 'Set preview.command and preview.args together.',
      })
      .refine(
        (value) =>
          [value.npmScript, value.script, value.command].filter(Boolean).length <= 1,
        {
          message:
            'Set only one of preview.npmScript, preview.script, or preview.command.',
        },
      )
      .optional(),
    features: z
      .object({
        path: z.string().trim().min(1).max(256).optional(),
      })
      .strict()
      .optional(),
    workspaces: z
      .object({
        agentWorktrees: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export type ProjectConfig = z.infer<typeof projectConfigSchema>
export type ProjectConfigInput = z.input<typeof projectConfigSchema>

export const projectConfigDiagnosticSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    file: z.string(),
    line: z.number().int().positive().optional(),
  })
  .strict()

export const projectConfigViewSchema = z
  .object({
    config: z
      .object({
        preview: z
          .object({
            command: z.string().nullable(),
            args: z.array(z.string()).nullable(),
            script: z.string().nullable(),
            npmScript: z.string().nullable(),
            envFile: z.string().nullable(),
            envKeys: z.array(z.string()),
          })
          .strict(),
        features: z
          .object({
            path: z.string(),
            fullPath: z.string(),
            exists: z.boolean(),
          })
          .strict(),
        workspaces: z
          .object({
            agentWorktrees: z.boolean().nullable(),
          })
          .strict(),
      })
      .strict(),
    source: z.enum(['config', 'default']),
    file: z.string().nullable(),
    configFile: z.string().nullable(),
    diagnostics: z.array(projectConfigDiagnosticSchema),
    warnings: z.array(z.string()),
  })
  .strict()

export type ProjectConfigDiagnostic = z.infer<typeof projectConfigDiagnosticSchema>
export type ProjectConfigView = z.infer<typeof projectConfigViewSchema>
