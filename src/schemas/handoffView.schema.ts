import { z } from 'zod'

import { agentConversationIdSchema } from './agentType.schema'
import type {
  Handoff,
  HandoffAssignment,
  HandoffDelivery,
  HandoffReport,
  HandoffRevision,
  HandoffRun,
  Initiative,
} from './handoff.schema'
import type { HandoffClarification } from './handoffClarification.schema'
import type { HandoffReview } from './handoffReview.schema'

/**
 * Read models for the Handoffs panel, the inline conversation cards, and the
 * attention counter. They are derived on every request from the authoritative
 * handoff records; nothing here is stored or independently mutable.
 */

/**
 * Status filters. Membership is defined once, in the handoffs module's
 * attention classification, and the server applies it, so every surface
 * agrees:
 * - active: implementing, clarification required, awaiting review, changes requested;
 * - queued: ready or queued, waiting to execute;
 * - attention: the actionable attention classification;
 * - completed: accepted, failed, or cancelled (success and failure stay distinct).
 */
export const handoffFilterSchema = z.enum([
  'all',
  'active',
  'queued',
  'attention',
  'completed',
])

export const handoffOverviewQuerySchema = z
  .object({
    /** Current-agent scope: the Manager's initiatives, or the work assigned to this conversation. */
    conversationId: agentConversationIdSchema.optional(),
    filter: handoffFilterSchema.default('all'),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().max(300).optional(),
  })
  .strict()

export const handoffAttentionKindSchema = z.enum([
  'authorization',
  'decision',
  'clarification',
  'failure',
  'intervention',
  'permission',
])

/** Why the person may need to act. Derived from persisted state, never stored. */
export const handoffAttentionSchema = z.object({
  kind: handoffAttentionKindSchema,
  reason: z.string(),
})

/** Why queued work has not started; waiting is not attention. */
export const handoffWaitingSchema = z.object({
  reason: z.string(),
  since: z.string().nullable(),
})

/** A conversation a handoff record refers to, as the panel can name and open it. */
export const handoffConversationRefSchema = z.object({
  id: z.string(),
  title: z.string(),
  typeName: z.string().nullable(),
  /** The model the conversation runs, from its snapshot. */
  modelId: z.string().nullable(),
  /** Started from the built-in Manager type. */
  manager: z.boolean(),
  archived: z.boolean(),
  /** False when the conversation was deleted; historical records keep the id. */
  exists: z.boolean(),
})

const recordSchema = <T>() =>
  z
    .object({ id: z.string() })
    .passthrough()
    .transform((value) => value as unknown as T)

const runSummarySchema = z
  .object({ id: z.string(), status: z.string() })
  .passthrough()
  .transform((value) => value as unknown as HandoffRunSummary)

export const handoffOverviewItemSchema = z.object({
  handoff: recordSchema<Handoff>(),
  attention: handoffAttentionSchema.nullable(),
  /** Every independent action the person can take on this handoff; `attention` is the first. */
  attentions: z.array(handoffAttentionSchema).default([]),
  waiting: handoffWaitingSchema.nullable(),
  latestRun: runSummarySchema.nullable(),
})

export const initiativeOverviewItemSchema = z.object({
  initiative: recordSchema<Initiative>(),
  attention: handoffAttentionSchema.nullable(),
  /** Accepted handoffs out of the handoffs currently defined (cancelled ones excluded). */
  progress: z.object({ accepted: z.number(), total: z.number() }),
  handoffs: z.array(handoffOverviewItemSchema),
})

export const handoffSummarySchema = z.object({
  active: z.number(),
  queued: z.number(),
  attention: z.number(),
  completed: z.number(),
})

export const handoffOverviewSchema = z.object({
  scope: z.object({
    conversationId: z.string().nullable(),
    relation: z.enum(['manager', 'implementation', 'none']).nullable(),
  }),
  /** Counted by the server over every record in scope, not over this page. */
  summary: handoffSummarySchema,
  initiatives: z.array(initiativeOverviewItemSchema),
  nextCursor: z.string().nullable(),
  conversations: z.record(z.string(), handoffConversationRefSchema),
})

export const handoffViewSchema = z.object({
  handoff: recordSchema<Handoff>(),
  initiative: z
    .object({ id: z.string() })
    .passthrough()
    .transform((value) => value as unknown as HandoffViewInitiative),
  revisions: z.array(z.unknown()).transform((value) => value as HandoffRevision[]),
  assignments: z.array(z.unknown()).transform((value) => value as HandoffAssignment[]),
  runs: z.array(z.unknown()).transform((value) => value as HandoffRun[]),
  deliveries: z.array(z.unknown()).transform((value) => value as HandoffDelivery[]),
  reports: z.array(z.unknown()).transform((value) => value as HandoffReport[]),
  /** Every question this handoff's runs asked their Manager, oldest first, with its outcome. */
  clarifications: z
    .array(z.unknown())
    .default([])
    .transform((value) => value as HandoffClarification[]),
  /** The Manager's structured reviews, oldest first; earlier ones are never rewritten. */
  reviews: z
    .array(z.unknown())
    .default([])
    .transform((value) => value as HandoffReview[]),
  attention: handoffAttentionSchema.nullable(),
  attentions: z.array(handoffAttentionSchema).default([]),
  waiting: handoffWaitingSchema.nullable(),
  conversations: z.record(z.string(), handoffConversationRefSchema),
  /** Present when requested: what Agent Center itself saw in each finished run's turns. */
  evidence: z
    .record(
      z.string(),
      z.object({
        turnOutcome: z.string(),
        runtimeError: z.string().nullable(),
        changedFiles: z.array(z.string()),
      }),
    )
    .optional(),
})

export type HandoffFilter = z.infer<typeof handoffFilterSchema>
export type HandoffOverviewQuery = z.input<typeof handoffOverviewQuerySchema>
export type HandoffAttention = z.infer<typeof handoffAttentionSchema>
export type HandoffAttentionKind = z.infer<typeof handoffAttentionKindSchema>
export type HandoffWaiting = z.infer<typeof handoffWaitingSchema>
export type HandoffConversationRef = z.infer<typeof handoffConversationRefSchema>
export type HandoffSummary = z.infer<typeof handoffSummarySchema>
export type HandoffRunSummary = Pick<
  HandoffRun,
  | 'id'
  | 'status'
  | 'revision'
  | 'destinationConversationId'
  | 'createdAt'
  | 'startedAt'
  | 'completedAt'
  | 'failure'
>
export type HandoffOverviewItem = z.infer<typeof handoffOverviewItemSchema>
export type InitiativeOverviewItem = z.infer<typeof initiativeOverviewItemSchema>
export type HandoffOverview = z.infer<typeof handoffOverviewSchema>
export type HandoffViewInitiative = Pick<
  Initiative,
  'id' | 'title' | 'status' | 'managerConversationId' | 'currentScopeVersion'
>
export type HandoffView = z.infer<typeof handoffViewSchema>
export type HandoffRunEvidence = NonNullable<HandoffView['evidence']>[string]

export const handoffArtifactProvenanceSchema = z.enum([
  'agent_reported',
  'runtime_observed',
  'repository_derived',
  'user_provided',
])

export const handoffExecutionTurnSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'agent', 'error']),
  kind: z.enum([
    'instructions',
    'report_request',
    'clarification_response',
    'response',
    'error',
    'answer',
  ]),
  text: z.string(),
  createdAt: z.string(),
  answers: z.array(z.object({ question: z.string(), answer: z.string() })).optional(),
  attachments: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
  changesCount: z.number().optional(),
})

export const handoffRunExecutionSchema = z.object({
  runId: z.string(),
  handoffId: z.string(),
  revision: z.number(),
  attemptNumber: z.number(),
  status: z.string(),
  destinationConversationId: z.string(),
  conversationExists: z.boolean(),
  conversationArchived: z.boolean(),
  modelId: z.string().nullable(),
  runtime: z.string().nullable(),
  workspaceBranch: z.string().nullable(),
  baseCommitSha: z.string().nullable(),
  headCommitSha: z.string().nullable(),
  providerSessionId: z.string().nullable(),
  activitySessionId: z.string().nullable(),
  providerTurnId: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  failure: z.string().nullable(),
  live: z.boolean(),
  attribution: z.enum(['exact', 'partial', 'unavailable']),
  attributionNote: z.string().nullable(),
  progress: z.string(),
  runtimeError: z.string().nullable(),
  ownershipUncertain: z.boolean(),
  plan: z.array(z.object({ step: z.string(), status: z.string() })).nullable(),
  activities: z.array(z.record(z.string(), z.unknown())),
  turns: z.array(handoffExecutionTurnSchema),
  question: z
    .object({
      id: z.string(),
      questions: z.array(z.unknown()),
      createdAt: z.string().optional(),
    })
    .nullable(),
  approval: z
    .object({
      id: z.string(),
      requestId: z.union([z.number(), z.string()]),
      kind: z.string(),
      title: z.string(),
      command: z.string().optional(),
      cwd: z.string().optional(),
      reason: z.string().optional(),
      permissions: z.record(z.string(), z.unknown()).optional(),
    })
    .nullable(),
  snapshotCapturedAt: z.string().nullable(),
  snapshotTruncated: z.boolean(),
  missingEvidenceReason: z.string().nullable(),
})

export const handoffArtifactFileSchema = z.object({
  path: z.string(),
  changeType: z.enum(['added', 'modified', 'deleted', 'renamed', 'unknown']),
  addedLines: z.number().nullable(),
  removedLines: z.number().nullable(),
  provenance: z.array(handoffArtifactProvenanceSchema),
  diffSource: z.enum(['turn_diff', 'commit_range', 'current_worktree', 'none']),
  diffAvailable: z.boolean(),
  fileExists: z.boolean(),
  canOpenInEditor: z.boolean(),
  openWorkspaceId: z.string().nullable(),
  validationNote: z.string().nullable(),
})

export const handoffArtifactTestSchema = z.object({
  command: z.string(),
  reportedStatus: z.enum(['passed', 'failed', 'not_run']),
  details: z.string().nullable(),
  provenance: z.literal('agent_reported'),
  runtimeEvidence: z
    .object({
      command: z.string(),
      exitCode: z.number().nullable(),
      status: z.string(),
      outputPreview: z.string().nullable(),
      truncated: z.boolean(),
      timestamp: z.string().nullable(),
    })
    .nullable(),
})

export const handoffArtifactMediaSchema = z.object({
  id: z.string(),
  label: z.string(),
  path: z.string().nullable(),
  sourceConversationId: z.string(),
  timestamp: z.string().nullable(),
  description: z.string().nullable(),
  provenance: handoffArtifactProvenanceSchema,
  available: z.boolean(),
  unavailableReason: z.string().nullable(),
  previewUrl: z.string().nullable(),
  downloadUrl: z.string().nullable(),
  canOpenInEditor: z.boolean(),
  openWorkspaceId: z.string().nullable(),
})

export const handoffBrowserPreviewSchema = z.object({
  id: z.string(),
  url: z.string(),
  label: z.string(),
  status: z.enum(['live', 'recorded_reference', 'unavailable']),
  provenance: handoffArtifactProvenanceSchema,
  note: z.string().nullable(),
})

export const handoffOtherArtifactSchema = z.object({
  id: z.string(),
  reference: z.string(),
  provenance: handoffArtifactProvenanceSchema,
  validationStatus: z.enum([
    'valid',
    'missing',
    'rejected_outside_workspace',
    'unsafe_url',
    'unverified',
  ]),
  note: z.string().nullable(),
})

export const handoffRunArtifactsSchema = z.object({
  runId: z.string(),
  handoffId: z.string(),
  revision: z.number(),
  attemptNumber: z.number(),
  status: z.string(),
  destinationConversationId: z.string(),
  conversationExists: z.boolean(),
  workspace: z.object({
    kind: z.enum(['worktree', 'shared', 'unavailable']),
    workspaceId: z.string().nullable(),
    branch: z.string().nullable(),
    exists: z.boolean(),
    label: z.string(),
  }),
  files: z.array(handoffArtifactFileSchema),
  gitDiff: z.object({
    mode: z.enum(['commit_range', 'turn_recorded', 'current_worktree', 'unavailable']),
    label: z.string(),
    baseCommitSha: z.string().nullable(),
    headCommitSha: z.string().nullable(),
    currentWorktreeAvailable: z.boolean(),
    unavailableReason: z.string().nullable(),
  }),
  tests: z.object({
    summary: z.object({
      totalReported: z.number(),
      reportedPassed: z.number(),
      reportedFailed: z.number(),
      reportedNotRun: z.number(),
      runtimeCorrelated: z.number(),
    }),
    items: z.array(handoffArtifactTestSchema),
  }),
  screenshots: z.array(handoffArtifactMediaSchema),
  attachments: z.array(handoffArtifactMediaSchema),
  browserPreviews: z.array(handoffBrowserPreviewSchema),
  otherArtifacts: z.array(handoffOtherArtifactSchema),
})

export const handoffRunDiffSchema = z.object({
  runId: z.string(),
  path: z.string(),
  source: z.enum(['turn_diff', 'commit_range', 'current_worktree']),
  label: z.string(),
  isCurrentWorktree: z.boolean(),
  diff: z.string(),
  truncated: z.boolean(),
  unavailableReason: z.string().nullable(),
})

export type HandoffArtifactProvenance = z.infer<typeof handoffArtifactProvenanceSchema>
export type HandoffExecutionTurn = z.infer<typeof handoffExecutionTurnSchema>
export type HandoffRunExecution = z.infer<typeof handoffRunExecutionSchema>
export type HandoffArtifactFile = z.infer<typeof handoffArtifactFileSchema>
export type HandoffArtifactTest = z.infer<typeof handoffArtifactTestSchema>
export type HandoffArtifactMedia = z.infer<typeof handoffArtifactMediaSchema>
export type HandoffBrowserPreview = z.infer<typeof handoffBrowserPreviewSchema>
export type HandoffOtherArtifact = z.infer<typeof handoffOtherArtifactSchema>
export type HandoffRunArtifacts = z.infer<typeof handoffRunArtifactsSchema>
export type HandoffRunDiff = z.infer<typeof handoffRunDiffSchema>
