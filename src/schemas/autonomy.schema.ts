import { z } from 'zod'

/**
 * The kinds of feature-workflow decisions a project can leave to its agents.
 * Each kind is decided by the person (`human`) or by the feature's agents
 * (`agent`); a person can also hand one pending item to the agent.
 */
export const autonomyKindSchema = z.enum([
  /** Plan and section sign-offs, with the rubrics they cover. */
  'plan',
  /** Rubric approvals outside a plan approval. */
  'rubrics',
  /** Accepting or rejecting decision drafts. */
  'decisions',
  /** Resolving open questions with a proposed answer. */
  'questions',
  /** Adding files to a task's scope during implementation. */
  'scope',
  /** Reopening finished work a plan change invalidated. */
  'reopen',
  /** Approving and merging verified work into local main. */
  'merge',
])

export type AutonomyKind = z.infer<typeof autonomyKindSchema>

export const autonomyChoiceSchema = z.enum(['human', 'agent'])

export type AutonomyChoice = z.infer<typeof autonomyChoiceSchema>

/** `features.autonomy` in agent-center.config.ts; unset kinds use the defaults. */
export const featureAutonomySchema = z
  .object(
    Object.fromEntries(
      autonomyKindSchema.options.map((kind) => [kind, autonomyChoiceSchema.optional()]),
    ) as Record<AutonomyKind, z.ZodOptional<typeof autonomyChoiceSchema>>,
  )
  .strict()

export type FeatureAutonomy = z.infer<typeof featureAutonomySchema>

/**
 * Who decides each kind when the project does not say. Routine bookkeeping
 * (scope additions nobody else owns, reopening work a person-approved plan
 * change invalidated) is the agent's; product and shipping choices stay the
 * person's until the project hands them over.
 */
export const DEFAULT_AUTONOMY: Record<AutonomyKind, AutonomyChoice> = {
  plan: 'human',
  rubrics: 'human',
  decisions: 'human',
  questions: 'human',
  scope: 'agent',
  reopen: 'agent',
  merge: 'human',
}

export const AUTONOMY_LABELS: Record<AutonomyKind, string> = {
  plan: 'Plan approval',
  rubrics: 'Rubric approval',
  decisions: 'Decisions',
  questions: 'Open questions',
  scope: 'Task file scope',
  reopen: 'Reopening invalidated work',
  merge: 'Merging verified work',
}

/**
 * A person handing one pending item to the feature's agents. The agent uses it
 * once, for that item only; it never changes the project's standing policy.
 */
export const autonomyDelegationSchema = z
  .object({
    id: z.string().min(1).max(80),
    kind: autonomyKindSchema,
    /** The item: `plan`, a decision or task id, `merge`, or a question id. */
    target: z.string().min(1).max(80),
    grantedBy: z.string().min(1).max(200),
    grantedAt: z.string(),
    usedAt: z.string().optional(),
    usedBy: z.string().optional(),
  })
  .strict()

export type AutonomyDelegation = z.infer<typeof autonomyDelegationSchema>
