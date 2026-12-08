import { z } from 'zod'

import {
  handoffRecordIdSchema,
  handoffReportInputSchema,
  handoffRevisionInputSchema,
  handoffStatusSchema,
  initiativeScopeSchema,
  initiativeStatusSchema,
} from './handoff.schema'

/**
 * The agent-facing handoff tools. Each is available to one role: Managers
 * coordinate, implementation conversations read their assignment and report.
 * No tool takes a caller identity, a conversation to act as, a repository
 * root, or a human approval: the caller is proven by its runtime credential,
 * and authorizing, resuming, merging, or deploying are not tools.
 */

const text = (max: number) => z.string().trim().min(1).max(max)

export type HandoffToolRole = 'manager' | 'implementation'

export type HandoffToolDefinition = {
  name: string
  role: HandoffToolRole
  description: string
  input: z.ZodObject<z.ZodRawShape>
}

const id = { id: handoffRecordIdSchema }

export const handoffToolDefinitions = [
  {
    name: 'initiative_create',
    role: 'manager',
    description:
      'Create an initiative draft owned by this Manager conversation, with its first scope version. Nothing runs until the user authorizes a scope version in Agent Center.',
    input: z
      .object({
        title: text(200),
        objective: text(8_000),
        scope: initiativeScopeSchema,
      })
      .strict(),
  },
  {
    name: 'initiative_get',
    role: 'manager',
    description:
      'Read one of this Manager’s initiatives: status, scope versions, authorizations, and its handoffs.',
    input: z.object(id).strict(),
  },
  {
    name: 'initiative_list',
    role: 'manager',
    description: 'List this Manager’s initiatives, newest first.',
    input: z.object({ status: initiativeStatusSchema.optional() }).strict(),
  },
  {
    name: 'initiative_revise_scope',
    role: 'manager',
    description:
      'Propose a new scope version. It is never covered by an earlier authorization: the initiative waits for the user to authorize it again.',
    input: z
      .object({
        ...id,
        expectedScopeVersion: z.number().int().min(1),
        reason: text(2_000),
        scope: initiativeScopeSchema,
      })
      .strict(),
  },
  {
    name: 'initiative_request_authorization',
    role: 'manager',
    description:
      'Ask the user to authorize the current scope version. Agent Center shows an authorization card in this conversation; only the user can authorize it there.',
    input: z.object({ ...id, expectedScopeVersion: z.number().int().min(1) }).strict(),
  },
  {
    name: 'initiative_request_decision',
    role: 'manager',
    description:
      'Stop autonomous work and wait for the user: a consequential decision, an unresolved blocker, or a scope question.',
    input: z.object({ ...id, reason: text(2_000) }).strict(),
  },
  {
    name: 'initiative_complete',
    role: 'manager',
    description:
      'Close an initiative as completed (every handoff closed, at least one accepted, nothing running) or failed. Never merges or deploys anything.',
    input: z
      .object({ ...id, outcome: z.enum(['completed', 'failed']), reason: text(2_000) })
      .strict(),
  },
  {
    name: 'handoff_create',
    role: 'manager',
    description:
      'Create an implementation handoff in an initiative with its complete instructions. Set relatedHandoffId when it continues earlier work, so it runs in the same implementation conversation.',
    input: z
      .object({
        initiativeId: handoffRecordIdSchema,
        title: text(200),
        relatedHandoffId: handoffRecordIdSchema.optional(),
        revision: handoffRevisionInputSchema.omit({ sourceMessageId: true }),
      })
      .strict(),
  },
  {
    name: 'handoff_get',
    role: 'manager',
    description:
      'Read one of this Manager’s handoffs: revisions, assignments, runs, deliveries, and the reports of its runs.',
    input: z.object(id).strict(),
  },
  {
    name: 'handoff_list',
    role: 'manager',
    description: 'List this Manager’s handoffs, newest first.',
    input: z
      .object({
        initiativeId: handoffRecordIdSchema.optional(),
        status: handoffStatusSchema.optional(),
      })
      .strict(),
  },
  {
    name: 'handoff_revise',
    role: 'manager',
    description:
      'Write a new revision of the instructions (for example after requesting changes). Earlier revisions are kept. Counts against the revision cycle limit once the handoff has run.',
    input: z
      .object({
        ...id,
        expectedRevision: z.number().int().min(0),
        revision: handoffRevisionInputSchema.omit({ sourceMessageId: true }),
      })
      .strict(),
  },
  {
    name: 'handoff_dispatch',
    role: 'manager',
    description:
      'Run the handoff’s current revision under the active authorization. Agent Center assigns or creates the implementation conversation, delivers the instructions, and returns the report to this conversation later. Returns immediately; do not wait or poll. Set newConversation to start fresh instead of continuing earlier work.',
    input: z.object({ ...id, newConversation: z.boolean().optional() }).strict(),
  },
  {
    name: 'handoff_review',
    role: 'manager',
    description:
      'Record your review of a handoff awaiting review: accepted (its acceptance criteria are satisfied, with evidence) or changes_requested with feedback. Accepting never merges or deploys.',
    input: z
      .object({
        ...id,
        decision: z.enum(['accepted', 'changes_requested']),
        feedback: z.string().trim().max(4_000).optional(),
      })
      .strict(),
  },
  {
    name: 'handoff_get_assignment',
    role: 'implementation',
    description:
      'Read the handoff this conversation is implementing right now: instructions, acceptance criteria, authorized scope, and the run id.',
    input: z.object({}).strict(),
  },
  {
    name: 'handoff_submit_report',
    role: 'implementation',
    description:
      'Submit the structured implementation report for your current handoff run, once, before ending your turn. Report actual results only.',
    input: z
      .object({
        runId: handoffRecordIdSchema.optional(),
        report: handoffReportInputSchema,
      })
      .strict(),
  },
] as const satisfies readonly HandoffToolDefinition[]

export type HandoffToolName = (typeof handoffToolDefinitions)[number]['name']

export const handoffToolNames = handoffToolDefinitions.map((tool) => tool.name)

/** A request from the handoff MCP server to the runtime that owns the credential. */
export const handoffToolRequestSchema = z
  .object({
    credential: z.string().min(32).max(200),
    tool: z.string().min(1).max(80),
    input: z.unknown(),
  })
  .strict()
