import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import { buildDecisionDossier } from '../../core/decisions/decisionDossier/decisionDossier'
import {
  previewPlanImpact,
  proposeDecisionDraft,
  withdrawDecisionDraft,
} from '../../core/decisions/decisionDrafts/decisionDrafts'
import {
  addOpenQuestion,
  proposeQuestionAnswer,
} from '../../core/decisions/openQuestions/openQuestions'
import { resolveDecisions } from '../../core/decisions/resolveDecisions/resolveDecisions'
import { loadFeatureBundle } from '../../core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../core/repositories/stateRepository/stateRepository'
import { decisionDraftInputSchema, type Author } from '../../schemas/decisionDraft.schema'

import { bounded, safeTool } from './helpers'

const authorSchema = z
  .object({
    agent: z.string().trim().max(200).optional(),
    session: z.string().trim().max(200).optional(),
    model: z.string().trim().max(120).optional(),
    by: z.string().trim().max(200).optional(),
  })
  .strict()

function resolveAuthor(args: {
  agent?: string
  session?: string
  model?: string
  by?: string
}): Author {
  const agent = args.agent?.trim() || process.env.AC_AGENT_NAME?.trim()
  if (agent) {
    const agentId = process.env.AC_AGENT_ID?.trim()
    return {
      type: 'agent',
      id: agent,
      ...(agentId ? { agentId } : {}),
      ...(args.session ? { sessionId: args.session } : {}),
      ...(args.model ? { model: args.model } : {}),
    }
  }
  if (args.by?.trim()) return { type: 'human', id: args.by.trim() }
  throw new Error(
    'Provide an agent name (or run inside a feature agent) or a human author.',
  )
}

const draftFields = decisionDraftInputSchema.shape

type DecisionToolContext = { server: McpServer; root: string }

export function registerDecisionTools(props: DecisionToolContext): void {
  registerDecisionInspection(props)
  registerDecisionProposals(props)
  registerDecisionWithdrawal(props)
  registerOpenQuestions(props)
}

function registerDecisionInspection(props: DecisionToolContext): void {
  props.server.registerTool(
    'decision_dossier',
    {
      title: 'Decision dossier',
      description:
        'Read the bounded decision view for a feature: plan version, approval state and changed sections, decision status and hashes, open drafts, open questions, and proposed answers. Read this before proposing a decision.',
      inputSchema: { featureId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          return buildDecisionDossier({
            feature: bundle.feature,
            state: bundle.state,
            planVersion: bundle.planVersion,
          })
        },
      }),
  )

  props.server.registerTool(
    'decision_drafts_list',
    {
      title: 'List decision drafts',
      description:
        'List proposal drafts with author, base plan version, supersession, and review state. Drafts do not change the plan version.',
      inputSchema: { featureId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          const resolved = resolveDecisions({
            feature: bundle.feature,
            state: bundle.state,
          })
          return {
            featureId: bundle.feature.id,
            planVersion: bundle.planVersion,
            drafts: bounded({ items: resolved.drafts, limit: 100 }).items,
          }
        },
      }),
  )
}

function registerDecisionProposals(props: DecisionToolContext): void {
  props.server.registerTool(
    'decision_propose',
    {
      title: 'Propose decision',
      description:
        'Save a decision proposal as a draft. The plan version does not change and nothing is approved. A human accepts the draft later. Agents must not approve decisions.',
      inputSchema: {
        featureId: z.string(),
        ...draftFields,
        author: authorSchema.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          const { featureId: _featureId, author: authorArgs, ...input } = args
          const parsed = decisionDraftInputSchema.parse(input)
          const mutated = await mutateFeatureState({
            activityRoot: props.root,
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (state) => {
              const result = proposeDecisionDraft({
                feature: bundle.feature,
                state,
                input: parsed,
                author: resolveAuthor(authorArgs ?? {}),
                planVersion: bundle.planVersion,
              })
              return { state: result.state, result: result.draft }
            },
          })
          const impact = previewPlanImpact({
            feature: bundle.feature,
            state: { ...bundle.state, decisions: mutated.state.decisions },
            draft: mutated.result,
          })
          return {
            featureId: bundle.feature.id,
            draft: mutated.result,
            planImpact: impact,
            revision: mutated.state.revision,
          }
        },
      }),
  )

  props.server.registerTool(
    'decision_supersede',
    {
      title: 'Supersede decision',
      description:
        'Propose a replacement for an existing decision. The replacement is a draft; the superseded decision changes only when a human accepts the draft.',
      inputSchema: {
        featureId: z.string(),
        from: z.string(),
        ...draftFields,
        author: authorSchema.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          const { featureId: _featureId, from, author: authorArgs, ...input } = args
          const parsed = decisionDraftInputSchema.parse({ ...input, supersedes: from })
          const mutated = await mutateFeatureState({
            activityRoot: props.root,
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (state) => {
              const result = proposeDecisionDraft({
                feature: bundle.feature,
                state,
                input: parsed,
                author: resolveAuthor(authorArgs ?? {}),
                planVersion: bundle.planVersion,
              })
              return { state: result.state, result: result.draft }
            },
          })
          return {
            featureId: bundle.feature.id,
            draft: mutated.result,
            revision: mutated.state.revision,
          }
        },
      }),
  )
}

function registerDecisionWithdrawal(props: DecisionToolContext): void {
  props.server.registerTool(
    'decision_withdraw',
    {
      title: 'Withdraw decision draft',
      description:
        'Remove one of your own decision drafts. Only the author can withdraw a draft.',
      inputSchema: {
        featureId: z.string(),
        draftId: z.string(),
        agent: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          const author = resolveAuthor({ agent: args.agent })
          const mutated = await mutateFeatureState({
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (state) => ({
              state: withdrawDecisionDraft({
                state,
                draftId: args.draftId,
                authorId: author.id,
              }),
              result: args.draftId,
            }),
          })
          return {
            featureId: bundle.feature.id,
            draftId: args.draftId,
            revision: mutated.state.revision,
          }
        },
      }),
  )
}

function registerOpenQuestions(props: DecisionToolContext): void {
  props.server.registerTool(
    'question_open',
    {
      title: 'Open question',
      description:
        'Add an open question to the feature plan. Agents may open questions; only a human resolves them. This changes the plan version.',
      inputSchema: {
        featureId: z.string(),
        question: z.string().min(1).max(2000),
        blocking: z.boolean().optional(),
        author: authorSchema.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const result = await addOpenQuestion({
            root: props.root,
            featureId: args.featureId,
            question: args.question,
            blocking: args.blocking === true,
            author: resolveAuthor(args.author ?? {}),
          })
          return { featureId: args.featureId, ...result }
        },
      }),
  )

  props.server.registerTool(
    'question_propose_answer',
    {
      title: 'Propose question answer',
      description:
        'Record a suggested answer to an open question. Proposals do not resolve the question and do not change the plan; a human still answers it.',
      inputSchema: {
        featureId: z.string(),
        questionId: z.string(),
        answer: z.string().min(1).max(5000),
        evidence: z.array(z.string().max(500)).max(20).optional(),
        author: authorSchema.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          const mutated = await mutateFeatureState({
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (state) => {
              const result = proposeQuestionAnswer({
                feature: bundle.feature,
                state,
                questionId: args.questionId,
                answer: args.answer,
                evidence: args.evidence ?? [],
                author: resolveAuthor(args.author ?? {}),
                planVersion: bundle.planVersion,
              })
              return { state: result.state, result: result.proposal }
            },
          })
          return {
            featureId: bundle.feature.id,
            proposal: mutated.result,
            revision: mutated.state.revision,
          }
        },
      }),
  )
}
