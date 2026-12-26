import { z } from 'zod'

import {
  autonomyChoiceSchema,
  autonomyKindSchema,
  featureAutonomySchema,
} from './autonomy.schema'

const invalidLogoPathSegment = (value: string): boolean => {
  const parts = value.replace(/\\/g, '/').split('/')
  return parts.some(
    (part) =>
      !part ||
      part === '.' ||
      part === '..' ||
      part === '.git' ||
      part === '.agent-center' ||
      part === 'node_modules',
  )
}

const projectLogoPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(1024)
  .refine(
    (value) =>
      !value.includes('\0') && !value.startsWith('/') && !/^[A-Za-z]:/.test(value),
    { message: 'Choose a project-relative image path.' },
  )
  .refine((value) => !invalidLogoPathSegment(value), {
    message: 'Choose a project-relative image path.',
  })
  .refine((value) => /\.(png|ico|jpe?g|webp|svg)$/i.test(value), {
    message: 'Choose a PNG, ICO, JPG, WebP, or SVG image.',
  })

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
        port: z.number().int().min(1).max(65535).optional(),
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
          message: 'Set only one of preview.npmScript or preview.command.',
        },
      )
      .optional(),
    features: z
      .object({
        path: z.string().trim().min(1).max(256).optional(),
        /** Which workflow decisions the feature's agents may make (see autonomy.schema). */
        autonomy: featureAutonomySchema.optional(),
        /**
         * Path patterns (regular expressions) that make a task high risk: two
         * evaluations and a different reviewer model. Replaces the default list.
         */
        highRiskPaths: z.array(z.string().trim().min(1).max(256)).max(50).optional(),
      })
      .strict()
      .optional(),
    workspaces: z
      .object({
        agentWorktrees: z.boolean().optional(),
      })
      .strict()
      .optional(),
    publishing: z
      .strictObject({
        website: z
          .strictObject({
            workflow: z.enum(['repository', 'deployment', 'cms', 'manual']),
            publicBaseUrl: z
              .url({ protocol: /^https$/ })
              .max(1024)
              .refine((value) => {
                const url = new URL(value)
                return !url.username && !url.password && !url.search && !url.hash
              })
              .optional(),
          })
          .optional(),
      })
      .optional(),
    project: z
      .object({
        logoPath: projectLogoPathSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export type ProjectConfig = z.infer<typeof projectConfigSchema>
export type ProjectConfigInput = z.input<typeof projectConfigSchema>

const previewPatchSchema = z
  .object({
    npmScript: z.string().trim().max(64).nullable().optional(),
    port: z.number().int().min(1).max(65535).nullable().optional(),
    command: z.string().trim().max(256).nullable().optional(),
    args: z.array(z.string().max(2048)).max(64).nullable().optional(),
    envFile: z.string().trim().max(1024).nullable().optional(),
    env: z.record(z.string().min(1).max(256), z.string().max(8192)).nullable().optional(),
  })
  .strict()

export const projectConfigPatchSchema = z
  .object({
    preview: previewPatchSchema.optional(),
    features: z
      .object({
        path: z.string().trim().max(256).nullable().optional(),
        /** Per kind: who decides it; null returns the kind to its default. */
        autonomy: z
          .partialRecord(autonomyKindSchema, autonomyChoiceSchema.nullable())
          .optional(),
      })
      .strict()
      .optional(),
    workspaces: z
      .object({ agentWorktrees: z.boolean().nullable().optional() })
      .strict()
      .optional(),
    project: z
      .object({ logoPath: z.string().trim().max(1024).nullable().optional() })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.preview !== undefined ||
      value.features !== undefined ||
      value.workspaces !== undefined ||
      value.project !== undefined,
    { message: 'Choose a project setting to save.' },
  )

export type ProjectConfigPatch = z.infer<typeof projectConfigPatchSchema>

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
            port: z.number().int().nullable(),
            defaultPort: z.number().int(),
            envFile: z.string().nullable(),
            envKeys: z.array(z.string()),
          })
          .strict(),
        features: z
          .object({
            path: z.string(),
            fullPath: z.string(),
            exists: z.boolean(),
            /** Who decides each kind: the project's choice over the defaults. */
            autonomy: z.record(autonomyKindSchema, autonomyChoiceSchema),
          })
          .strict(),
        workspaces: z
          .object({
            agentWorktrees: z.boolean().nullable(),
          })
          .strict(),
        project: z
          .object({
            logoPath: z.string().nullable(),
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
