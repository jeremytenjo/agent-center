import { z } from 'zod'

/**
 * The built-in Feature Manager type always exists, cannot be deleted, and is
 * the type every feature agent resolves to. Custom types never replace it.
 */
export const FEATURE_MANAGER_AGENT_TYPE_ID = 'feature-manager'

/**
 * The built-in type keeps this fixed prompt so a stored copy can never change
 * the Feature Manager workflow. Feature agents use the generated feature
 * briefing instead of this text.
 */
export const FEATURE_MANAGER_AGENT_TYPE_PROMPT =
  'This built-in type is bound to a Feature Manager feature. Feature agents load the generated feature briefing, the Feature Manager CLI, decision drafts, and the plan approval gates. It does not run generic repository conversations.'

/**
 * The built-in setup assistant is always available in a project. It owns the
 * "Project setup" conversation and stays available after setup for Agent Center
 * questions, troubleshooting, and upgrades.
 */
export const SETUP_ASSISTANT_AGENT_TYPE_ID = 'setup-assistant'

export const SETUP_ASSISTANT_AGENT_TYPE_PROMPT =
  'You are the Agent Center setup and support assistant for this project. Answer questions about Agent Center, its settings, features, agents, previews, and workflows, including after initial setup is complete. Help diagnose issues and help upgrade Agent Center when requested. Inspect the actual installation, version, project configuration, and available documentation before recommending or performing an upgrade; do not invent an upgrade mechanism. When available, consult the README.md and docs/feature-manager-reference.md in AGENT_CENTER_HOME, or the installed package’s documentation. Respect the existing repository and feature boundaries, and explain anything you cannot verify.'

export const agentTypeIdSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Agent type ids must be lowercase kebab-case.')
  .max(64)

export const agentConversationIdSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9-]*$/,
    'Conversation ids are letters, numbers, and dashes.',
  )
  .max(80)

export const agentTypeNameSchema = z
  .string()
  .trim()
  .min(1, 'Give the agent type a name.')
  .max(80)

export const agentPromptSchema = z
  .string()
  .trim()
  .min(1, 'Give the agent type a system prompt.')
  .max(40_000)

export const agentDescriptionSchema = z.string().trim().max(400)

export const agentModelIdSchema = z
  .string()
  .trim()
  .min(1, 'Choose a default model.')
  .max(80)

export const agentEffortSchema = z.string().trim().min(1).max(40)

export const agentConversationTitleSchema = z.string().trim().min(1).max(120)

export const agentTypeInputSchema = z
  .object({
    name: agentTypeNameSchema,
    description: agentDescriptionSchema.optional(),
    systemPrompt: agentPromptSchema,
    defaultModelId: agentModelIdSchema,
    defaultEffort: agentEffortSchema,
  })
  .strict()

export const agentTypeUpdateInputSchema = agentTypeInputSchema
  .partial()
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: 'Change at least one agent type field.',
  })

export const agentInstructionProfileSchema = z.enum(['feature', 'general', 'task'])

export const agentTypeSchema = z
  .object({
    id: agentTypeIdSchema,
    name: agentTypeNameSchema,
    description: agentDescriptionSchema,
    systemPrompt: agentPromptSchema,
    defaultModelId: agentModelIdSchema,
    defaultEffort: agentEffortSchema,
    builtIn: z.boolean(),
    instructionProfile: agentInstructionProfileSchema.optional(),
    requiresFeature: z.boolean(),
    archivedAt: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict()

export const agentTypesFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    types: z.array(agentTypeSchema),
  })
  .strict()
  .superRefine((file, context) => {
    const ids = new Set<string>()
    for (const [index, type] of file.types.entries()) {
      if (ids.has(type.id)) {
        context.addIssue({
          code: 'custom',
          message: `Duplicate agent type id ${type.id}.`,
          path: ['types', index, 'id'],
        })
      }
      ids.add(type.id)
    }
  })

export const agentConversationMessageRoleSchema = z.enum(['user', 'agent', 'error'])

/**
 * Actions a manually added assistant message can offer in the chat. The action
 * id is interpreted by the surface that renders the conversation.
 */
export const agentConversationCtaSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    label: z.string().trim().min(1).max(60),
    description: z.string().trim().max(160).optional(),
    action: z.string().trim().min(1).max(120),
    tone: z.enum(['primary', 'secondary']).optional(),
  })
  .strict()

/**
 * Stored conversations are written by whichever build is running. Older
 * processes must be able to read and re-save newer optional fields instead of
 * rejecting the whole conversation, so persisted state is not strict.
 */
export const agentConversationMessageSchema = z
  .object({
    id: z.string().min(1).max(80),
    role: agentConversationMessageRoleSchema,
    text: z.string().max(40_000),
    ctas: z.array(agentConversationCtaSchema).max(4).optional(),
    attachments: z
      .array(
        z.object({ id: z.string().uuid(), name: z.string().min(1).max(255) }).strict(),
      )
      .max(5)
      .optional(),
    createdAt: z.string(),
  })
  .passthrough()

export const agentConversationInputSchema = z
  .object({
    typeId: agentTypeIdSchema,
    title: agentConversationTitleSchema.optional(),
    modelId: agentModelIdSchema.optional(),
    effort: agentEffortSchema.optional(),
    workspaceId: z.string().min(1).max(200).optional(),
    workspaceBranch: z.string().min(1).max(500).optional(),
  })
  .strict()

export const agentConversationUpdateInputSchema = z
  .object({
    title: agentConversationTitleSchema.optional(),
    modelId: agentModelIdSchema.optional(),
    effort: agentEffortSchema.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: 'Change at least one conversation setting.',
  })

/**
 * A conversation stores the type name, prompt, model, and effort it started
 * with. Type edits never rewrite this snapshot.
 */
export const agentConversationSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: agentConversationIdSchema,
    typeId: agentTypeIdSchema,
    typeName: agentTypeNameSchema,
    systemPrompt: agentPromptSchema,
    modelId: agentModelIdSchema,
    effort: agentEffortSchema,
    agentWorktree: z.boolean().optional(),
    workspaceId: z.string().min(1).max(200).optional(),
    workspaceBranch: z.string().min(1).max(500).optional(),
    title: agentConversationTitleSchema.optional(),
    unread: z.boolean().optional(),
    pinnedAt: z.string().optional(),
    archivedAt: z.string().optional(),
    messages: z.array(agentConversationMessageSchema).max(2_000),
    threadId: z.string().trim().min(1).max(200).optional(),
    dshSessionId: z.string().trim().min(1).max(200).optional(),
    workingSince: z.string().optional(),
    lastError: z.string().max(4_000).optional(),
    lastActivityAt: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough()

export type AgentType = z.infer<typeof agentTypeSchema>
export type AgentTypeInput = z.infer<typeof agentTypeInputSchema>
export type AgentTypeUpdateInput = z.infer<typeof agentTypeUpdateInputSchema>
export type AgentTypesFile = z.infer<typeof agentTypesFileSchema>
export type AgentConversation = z.infer<typeof agentConversationSchema>
export type AgentConversationInput = z.infer<typeof agentConversationInputSchema>
export type AgentConversationUpdateInput = z.infer<
  typeof agentConversationUpdateInputSchema
>
export type AgentConversationMessage = z.infer<typeof agentConversationMessageSchema>
export type AgentConversationCta = z.infer<typeof agentConversationCtaSchema>
export type AgentConversationMessageRole = z.infer<
  typeof agentConversationMessageRoleSchema
>
