import { z } from 'zod'
import { migrateAgentTypeKeys } from './agentType.schema'

export const agentModelRuntimeSchema = z.enum(['codex', 'dsh', 'claude', 'antigravity'])
export const agentModelProviderSchema = z.enum([
  'openai',
  'deepseek',
  'anthropic',
  'google',
  'custom',
])

export const agentModelAuthSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('cli') }).strict(),
  z
    .object({
      type: z.literal('api-key'),
      envKey: z
        .string()
        .trim()
        .regex(/^[A-Z][A-Z0-9_]*$/)
        .max(80),
    })
    .strict(),
])

export const agentModelConfigSchema = z
  .object({
    id: z
      .string()
      .regex(/^[a-z0-9][a-z0-9.-]*$/)
      .max(64),
    label: z.string().trim().min(1).max(80),
    shortName: z.string().trim().min(1).max(16),
    description: z.string().trim().max(200),
    provider: agentModelProviderSchema,
    providerName: z.string().trim().min(1).max(40),
    model: z.string().trim().min(1).max(100),
    runtime: agentModelRuntimeSchema,
    auth: agentModelAuthSchema,
    command: z.string().trim().min(1).max(500).nullable(),
    apiKey: z.string().min(1).max(500).nullable(),
    efforts: z.array(z.string().trim().min(1).max(40)).min(1).max(10).optional(),
    defaultEffort: z.string().trim().min(1).max(40).optional(),
    enabled: z.boolean(),
  })
  .strict()

/** A per-agent-type default model and effort, used when a conversation starts. */
export const agentModelTypeDefaultSchema = z
  .object({
    modelId: z.string().min(1).max(64),
    effort: z.string().trim().min(1).max(40),
  })
  .strict()

/**
 * The models a conversation of one agent type moves to, in order, when its
 * model runs out of credits or hits its usage limit.
 */
export const agentModelTypeFallbacksSchema = z.array(agentModelTypeDefaultSchema).max(8)

export const agentModelSettingsSchema = z
  .object({
    schemaVersion: z.literal(1),
    defaultModelId: z.string().min(1),
    defaultEffort: z.string().trim().min(1).max(40).default('medium'),
    commitMessageModelId: z.string().min(1).max(64).optional(),
    commitMessageEffort: z.string().trim().min(1).max(40).optional(),
    planningModelId: z.string().min(1).max(64).optional(),
    planningEffort: z.string().trim().min(1).max(40).optional(),
    /** The Claude model and effort that answer Ask Agent Center questions. */
    guideModelId: z.string().min(1).max(64).optional(),
    guideEffort: z.string().trim().min(1).max(40).optional(),
    codexAccountId: z.string().trim().min(1).max(64).nullable().default(null),
    /**
     * Which Claude Code sign-in the project uses: the machine's own Claude Code
     * login, or an isolated per-project login. Unset means the machine login.
     */
    claudeAccount: z.enum(['machine', 'project']).optional(),
    configuredProviders: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    providerDefaults: z
      .record(z.string().trim().min(1).max(40), z.string().min(1))
      .default({}),
    typeDefaults: z
      .record(z.string().trim().min(1).max(64), agentModelTypeDefaultSchema)
      .default({})
      .transform(migrateAgentTypeKeys),
    typeFallbacks: z
      .record(z.string().trim().min(1).max(64), agentModelTypeFallbacksSchema)
      .default({})
      .transform(migrateAgentTypeKeys),
    models: z.array(agentModelConfigSchema).min(1),
  })
  .superRefine((settings, context) => {
    const ids = new Set<string>()
    for (const model of settings.models) {
      if (ids.has(model.id))
        context.addIssue({
          code: 'custom',
          message: `Duplicate model id ${model.id}.`,
          path: ['models'],
        })
      ids.add(model.id)
    }
    if (
      !settings.models.some(
        (model) => model.id === settings.defaultModelId && model.enabled,
      )
    ) {
      context.addIssue({
        code: 'custom',
        message: 'The default model must exist and be enabled.',
        path: ['defaultModelId'],
      })
    }
    if (!settings.models.some((model) => model.enabled)) {
      context.addIssue({
        code: 'custom',
        message: 'Keep at least one model enabled.',
        path: ['models'],
      })
    }
    for (const [typeId, value] of Object.entries(settings.typeDefaults)) {
      const model = settings.models.find((candidate) => candidate.id === value.modelId)
      if (!model || !model.enabled) {
        context.addIssue({
          code: 'custom',
          message: `The default model for ${typeId} must exist and be enabled.`,
          path: ['typeDefaults', typeId],
        })
        continue
      }
      if (model.efforts?.length && !model.efforts.includes(value.effort)) {
        context.addIssue({
          code: 'custom',
          message: `The default model for ${typeId} supports ${model.efforts.join(', ')} effort.`,
          path: ['typeDefaults', typeId],
        })
      }
    }
    for (const [providerName, modelId] of Object.entries(settings.providerDefaults)) {
      const model = settings.models.find((candidate) => candidate.id === modelId)
      if (!model || !model.enabled || model.providerName !== providerName) {
        context.addIssue({
          code: 'custom',
          message: `The default for ${providerName} must be an enabled model from that provider.`,
          path: ['providerDefaults', providerName],
        })
      }
    }
  })

export const agentModelInputSchema = z
  .object({
    id: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9.-]*$/)
      .max(64)
      .optional(),
    label: z.string().trim().min(1).max(80),
    description: z.string().trim().max(200).optional(),
    provider: agentModelProviderSchema,
    providerName: z.string().trim().min(1).max(40),
    model: z.string().trim().min(1).max(100),
    runtime: agentModelRuntimeSchema,
    auth: agentModelAuthSchema,
    command: z.string().trim().min(1).max(500).nullable().optional(),
    apiKey: z.string().max(500).optional(),
    efforts: z.array(z.string().trim().min(1).max(40)).min(1).max(10).optional(),
    defaultEffort: z.string().trim().min(1).max(40).optional(),
    clearApiKey: z.boolean().optional(),
    enabled: z.boolean().optional(),
  })
  .strict()

export type AgentModelAuth = z.infer<typeof agentModelAuthSchema>
export type AgentModelConfig = z.infer<typeof agentModelConfigSchema>
export type AgentModelSettings = z.infer<typeof agentModelSettingsSchema>
export type AgentModelInput = z.infer<typeof agentModelInputSchema>
export type AgentModelSummary = Omit<AgentModelConfig, 'apiKey'> & {
  hasApiKey: boolean
  ready: boolean
  commandAvailable: boolean
  resolvedCommand: string
  signedIn?: boolean
}
export type AgentModelSettingsView = {
  codexAccountId: string | null
  claudeAccount: 'machine' | 'project'
  configuredProviders: string[]
  defaultModelId: string
  defaultEffort: string
  commitMessageModelId: string
  commitMessageEffort: string
  planningModelId: string
  planningEffort: string
  guideModelId: string
  guideEffort: string
  providerDefaults: Record<string, string>
  typeDefaults: Record<string, AgentModelTypeDefault>
  /** Each agent type's ordered fallback models; absent in older responses. */
  typeFallbacks?: Record<string, AgentModelTypeDefault[]>
  models: AgentModelSummary[]
}

export type AgentModelTypeDefault = z.infer<typeof agentModelTypeDefaultSchema>
