import { z } from 'zod'

import { decisionDraftSchema, questionProposalSchema } from './decisionDraft.schema'
import {
  evaluationRunSchema,
  productionRunSchema,
  regressionCaseSchema,
} from './evaluation.schema'
import { featureIdSchema, rubricIdSchema } from './ids'
import { autonomyDelegationSchema } from './autonomy.schema'
import { migrateAgentTypeId, questionAnswerRecordSchema } from './agentType.schema'

export const taskStatusSchema = z.enum([
  'todo',
  'in_progress',
  'implemented',
  'in_review',
  'verified',
  'blocked',
  'changes_required',
])

export const taskStateSchema = z
  .object({
    status: taskStatusSchema.default('todo'),
    claimedBy: z.string().optional(),
    claimSession: z.string().optional(),
    claimedAt: z.string().optional(),
    baseRevision: z.string().optional(),
    implementationBaseRevision: z
      .string()
      .regex(/^[0-9a-f]{40,64}$/)
      .optional(),
    claimChangedFiles: z.array(z.string()).optional(),
    implementationModel: z.string().optional(),
    implementationProvider: z.string().optional(),
    reviewModel: z.string().optional(),
    reviewProvider: z.string().optional(),
    updatedAt: z.string(),
    planVersion: z.string().optional(),
    /** Hash of the task and the requirements and criteria it implements, at claim. */
    scopeVersion: z.string().optional(),
    /** Files added to the task's scope during implementation, with who allowed them. */
    scopeExtensions: z
      .array(
        z
          .object({
            path: z.string().min(1),
            addedAt: z.string(),
            addedBy: z.string(),
            actor: z.enum(['human', 'agent']),
          })
          .strict(),
      )
      .optional(),
    /** Files outside the scope waiting for the person to allow them. */
    scopeRequest: z
      .object({ paths: z.array(z.string().min(1)).min(1), requestedAt: z.string() })
      .strict()
      .optional(),
    blockedReason: z.string().optional(),
    changesRequiredReason: z.string().optional(),
    completionNote: z.string().optional(),
    reviewedBy: z.string().optional(),
    reviewSession: z.string().optional(),
    reviewedAt: z.string().optional(),
    verifiedBy: z.string().optional(),
    verifiedAt: z.string().optional(),
    verifiedRevision: z
      .string()
      .regex(/^[0-9a-f]{40,64}$/)
      .optional(),
    history: z
      .array(
        z
          .object({
            from: z.string(),
            to: taskStatusSchema,
            at: z.string(),
            actor: z.string(),
            session: z.string().optional(),
            reason: z.string().optional(),
          })
          .strict(),
      )
      .default([]),
  })
  .strict()

export const planApprovalSchema = z
  .object({
    planVersion: z.string(),
    approvedBy: z.string(),
    approvedAt: z.string(),
    actor: z.enum(['human', 'agent']).default('human'),
    note: z.string().optional(),
    acknowledgedAssumptionIds: z.array(z.string()).default([]),
    planSnapshot: z.record(z.string(), z.string()).optional(),
    checklist: z
      .object({
        problemUnderstood: z.boolean(),
        usersIdentified: z.boolean(),
        outcomeClear: z.boolean(),
        worthBuilding: z.boolean(),
      })
      .strict(),
  })
  .strict()

export const featureSectionSchema = z.enum([
  'summary',
  'flow',
  'architecture',
  'tasks',
  'evals',
])

export const sectionApprovalSchema = z
  .object({
    section: featureSectionSchema,
    planVersion: z.string(),
    /** The content hashes of the plan parts this sign-off covers, when it was given. */
    sectionHashes: z.record(z.string(), z.string()).optional(),
    approvedBy: z.string(),
    approvedAt: z.string(),
    actor: z.enum(['human', 'agent']).default('human'),
    note: z.string().optional(),
  })
  .strict()

export const rubricApprovalSchema = z
  .object({
    rubricId: rubricIdSchema,
    rubricVersion: z.number().int().positive(),
    contentHash: z.string(),
    approvedBy: z.string(),
    approvedAt: z.string(),
    actor: z.enum(['human', 'agent']).default('human'),
    note: z.string().optional(),
    planVersion: z.string(),
  })
  .strict()

export const decisionApprovalSchema = z
  .object({
    decisionId: z.string(),
    contentHash: z.string(),
    approvedBy: z.string(),
    approvedAt: z.string(),
    actor: z.enum(['human', 'agent']).default('human'),
    note: z.string().optional(),
  })
  .strict()

export const agentRunSchema = z
  .object({
    id: z.string(),
    taskId: z.string(),
    planVersion: z.string(),
    status: z.enum(['starting', 'running', 'completed', 'failed', 'interrupted']),
    startedAt: z.string(),
    finishedAt: z.string().optional(),
    threadId: z.string().optional(),
    agentId: z.string().optional(),
    error: z.string().optional(),
    ownerPid: z.number().int().positive().optional(),
  })
  .strict()

export const featureAgentMessageSchema = z
  .object({
    id: z.string(),
    role: z.enum(['user', 'agent', 'error']),
    /** Copied from provider history during handoff. Its timestamp is the copy time. */
    providerItem: z.literal(true).optional(),
    text: z.string(),
    /** Set on the human's answer to the agent's questions. */
    answers: z.array(questionAnswerRecordSchema).max(10).optional(),
    createdAt: z.string(),
  })
  .strict()

export const featureAgentSchema = z
  .object({
    id: z
      .string()
      .regex(/^agent-[a-z0-9-]+$/)
      .max(64),
    name: z.string().trim().min(1).max(80),
    goal: z.string().trim().max(500).optional(),
    reasoningEffort: z.string().trim().min(1).max(40).optional(),
    modelId: z.string().min(1).max(80),
    typeId: z
      .string()
      .trim()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(64)
      .transform(migrateAgentTypeId)
      .optional(),
    startedAt: z.string().optional(),
    threadId: z.string().optional(),
    dshSessionId: z.string().optional(),
    messages: z.array(featureAgentMessageSchema).optional(),
    searchMessages: z.array(featureAgentMessageSchema).optional(),
    lastActivityAt: z.string().optional(),
    lastAgentActivityAt: z.string().optional(),
    lastReadAt: z.string().optional(),
    pinnedAt: z.string().optional(),
    archivedAt: z.string().optional(),
    workingSince: z.string().optional(),
    worktreeBranch: z.string().trim().min(1).max(200).optional(),
    worktreePrunedAt: z.string().optional(),
    lastError: z.string().optional(),
    createdAt: z.string(),
  })
  .strict()

export type FeatureAgent = z.infer<typeof featureAgentSchema>
export type FeatureAgentMessage = z.infer<typeof featureAgentMessageSchema>

export type AgentRun = z.infer<typeof agentRunSchema>

export const featureArchiveEventSchema = z
  .object({
    at: z.string(),
    actor: z.string().trim().min(1),
    action: z.enum(['archived', 'unarchived']),
    reason: z.string().trim().min(1),
  })
  .strict()

export const featureArchiveSchema = z
  .object({
    archivedAt: z.string().optional(),
    archivedBy: z.string().optional(),
    archivedReason: z.string().optional(),
    events: z.array(featureArchiveEventSchema).default([]),
  })
  .strict()

export const featureStateSchema = z
  .object({
    schemaVersion: z.literal(1),
    featureId: featureIdSchema,
    archive: featureArchiveSchema.optional(),
    revision: z.number().int().nonnegative().default(0),
    plan: z
      .object({
        approvedPlanVersion: z.string().nullable().default(null),
        approvals: z.array(planApprovalSchema).default([]),
      })
      .strict()
      .default({ approvedPlanVersion: null, approvals: [] }),
    rubrics: z
      .object({
        approvals: z.array(rubricApprovalSchema).default([]),
      })
      .strict()
      .default({ approvals: [] }),
    decisions: z
      .object({
        approvals: z.array(decisionApprovalSchema).default([]),
        drafts: z.array(decisionDraftSchema).default([]),
      })
      .strict()
      .default({ approvals: [], drafts: [] }),
    questions: z
      .object({
        proposals: z.array(questionProposalSchema).default([]),
      })
      .strict()
      .default({ proposals: [] }),
    sectionApprovals: z.array(sectionApprovalSchema).default([]),
    /** Pending items a person handed to the feature's agents. */
    delegations: z.array(autonomyDelegationSchema).optional(),
    tasks: z.record(z.string(), taskStateSchema).default({}),
    agentRuns: z.array(agentRunSchema).optional(),
    featureAgents: z.array(featureAgentSchema).optional(),
    activeFeatureAgentId: z.string().optional(),
    featureAgentThreadId: z.string().optional(),
    featureAgentModel: z.string().optional(),
    featureAgentDshSessionId: z.string().optional(),
    featureAgentMessages: z.array(featureAgentMessageSchema).optional(),
    evaluationRuns: z.array(evaluationRunSchema).default([]),
    productionRuns: z.array(productionRunSchema).default([]),
    regressionCases: z.array(regressionCaseSchema).default([]),
    pinnedAt: z.string().optional(),
    updatedAt: z.string(),
  })
  .strict()

export type TaskStatus = z.infer<typeof taskStatusSchema>
export type TaskState = z.infer<typeof taskStateSchema>
export type PlanApproval = z.infer<typeof planApprovalSchema>
export type RubricApproval = z.infer<typeof rubricApprovalSchema>
export type DecisionApproval = z.infer<typeof decisionApprovalSchema>
export type DecisionDraftState = z.infer<typeof decisionDraftSchema>
export type QuestionProposalState = z.infer<typeof questionProposalSchema>
export type SectionApproval = z.infer<typeof sectionApprovalSchema>
export type FeatureSection = z.infer<typeof featureSectionSchema>
export type FeatureState = z.infer<typeof featureStateSchema>
export type FeatureStateInput = z.input<typeof featureStateSchema>
