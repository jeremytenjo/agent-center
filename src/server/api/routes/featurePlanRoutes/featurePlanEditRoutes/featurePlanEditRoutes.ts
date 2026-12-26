import type { Route } from '../../../routeContext/routeContext'
import { readBody, sendJson } from '../../../http/http'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { renameFeature } from '../../../../../core/features/renameFeature/renameFeature'
import { loadFeatureBundle } from '../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../../../../core/repositories/stateRepository/stateRepository'
import {
  proposeDecisionDraft,
  previewPlanImpact,
  acceptDecisionDraft,
  rejectDecisionDraft,
} from '../../../../../core/decisions/decisionDrafts/decisionDrafts'
import { resolvePlanApproval } from '../../../../../core/approvals/resolvePlanApproval/resolvePlanApproval'
import { changedPlanSections } from '../../../../../core/version/computePlanSections/computePlanSections'
import { approveDecision } from '../../../../../core/approvals/approveDecision/approveDecision'
import { decisionDraftInputSchema } from '../../../../../schemas/decisionDraft.schema'
import { z } from 'zod'

export const decisionDraftCreateBodySchema = decisionDraftInputSchema
  .extend({ authoredBy: z.string().min(1).optional() })
  .strict()

export const decisionDraftAcceptBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    acceptedBy: z.string().min(1),
    approve: z.boolean().optional(),
    note: z.string().optional(),
  })
  .strict()

export const decisionDraftRejectBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    reviewedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

export const decisionApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

export const renameFeatureBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160),
  })
  .strict()

export const featurePlanEditRoutes: Route[] = [
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/title$/,
    handle: async ({ request, response, options, match: renameMatch }) => {
      const parsed = renameFeatureBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'A feature title under 160 characters is required.',
        })
      }
      const result = await renameFeature({
        root: options.root,
        featureId: renameMatch[1],
        title: parsed.data.title,
      })
      sendJson({ response, status: 200, body: result })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/decision-drafts$/,
    handle: async ({ request, response, options, match: decisionDraftCreateMatch }) => {
      const rawBody = await readBody({ request })
      const body = (
        typeof rawBody === 'object' && rawBody !== null ? rawBody : {}
      ) as Record<string, unknown>
      const authoredBy =
        typeof body.authoredBy === 'string' && body.authoredBy.trim()
          ? body.authoredBy.trim()
          : 'human'
      const parsed = decisionDraftCreateBodySchema.safeParse(body)
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: `Decision draft is invalid: ${parsed.error.issues
            .map((issue) => `${issue.path.join('.') || 'input'} ${issue.message}`)
            .join('; ')}`,
        })
      }
      const { authoredBy: _authoredBy, ...input } = parsed.data
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: decisionDraftCreateMatch[1],
      })
      const mutated = await mutateFeatureState({
        activityRoot: options.root,
        featureId: bundle.feature.id,
        stateFile: bundle.stateFile,
        mutate: (state) => {
          const result = proposeDecisionDraft({
            feature: bundle.feature,
            state,
            input,
            author: { type: 'human', id: authoredBy },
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
      sendJson({
        response,
        status: 200,
        body: {
          featureId: bundle.feature.id,
          draft: mutated.result,
          planImpact: impact,
          revision: mutated.state.revision,
        },
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/decision-drafts\/(D-\d{2,})\/(accept|reject)$/,
    handle: async ({ request, response, options, match: decisionDraftActionMatch }) => {
      const featureId = decisionDraftActionMatch[1]
      const draftId = decisionDraftActionMatch[2]
      const action = decisionDraftActionMatch[3]
      if (action === 'accept') {
        const parsed = decisionDraftAcceptBodySchema.safeParse(
          await readBody({ request }),
        )
        if (!parsed.success) {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message:
              'Accepting a draft requires confirmHuman: true and an acceptor name.',
          })
        }
        const result = await acceptDecisionDraft({
          root: options.root,
          featureId,
          draftId,
          acceptedBy: parsed.data.acceptedBy,
          approve: parsed.data.approve !== false,
          ...(parsed.data.note ? { note: parsed.data.note } : {}),
        })
        sendJson({ response, status: 200, body: result })
        return
      }
      const parsed = decisionDraftRejectBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Rejecting a draft requires confirmHuman: true and a reviewer name.',
        })
      }
      const bundle = await loadFeatureBundle({ root: options.root, featureId })
      const mutated = await mutateFeatureState({
        activityRoot: options.root,
        featureId,
        stateFile: bundle.stateFile,
        mutate: (state) => {
          const result = rejectDecisionDraft({
            state,
            draftId,
            reviewedBy: parsed.data.reviewedBy,
            ...(parsed.data.note ? { note: parsed.data.note } : {}),
          })
          return { state: result.state, result: result.draft }
        },
      })
      sendJson({
        response,
        status: 200,
        body: { featureId, draft: mutated.result, revision: mutated.state.revision },
      })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/approval$/,
    handle: async ({ response, options, match: approvalSummaryMatch }) => {
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: approvalSummaryMatch[1],
      })
      const approval = resolvePlanApproval({
        feature: bundle.feature,
        planVersion: bundle.planVersion,
        approvals: bundle.state.plan.approvals,
        sectionApprovals: bundle.state.sectionApprovals,
      })
      const latestApproval = [...bundle.state.plan.approvals].sort((left, right) =>
        right.approvedAt.localeCompare(left.approvedAt),
      )[0]
      const changedSections = approval.stale
        ? changedPlanSections({
            feature: bundle.feature,
            snapshot: latestApproval?.planSnapshot,
          })
        : []
      sendJson({
        response,
        status: 200,
        body: {
          featureId: bundle.feature.id,
          planVersion: bundle.planVersion,
          approved: approval.approved,
          stale: approval.stale,
          changedSections,
          approvedBy: approval.currentApproval?.approvedBy ?? null,
          approvedAt: approval.currentApproval?.approvedAt ?? null,
          openDrafts: bundle.state.decisions.drafts.filter(
            (draft) => draft.status === 'draft',
          ).length,
        },
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/decisions\/(D-\d{2,})\/approve$/,
    handle: async ({ request, response, options, match: decisionApprovalMatch }) => {
      const parsed = decisionApprovalBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Decision approval requires confirmHuman: true and an approver name.',
        })
      }
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: decisionApprovalMatch[1],
      })
      const mutated = await mutateFeatureState({
        activityRoot: options.root,
        featureId: bundle.feature.id,
        stateFile: bundle.stateFile,
        mutate: (state) => {
          const result = approveDecision({
            feature: bundle.feature,
            state,
            decisionId: decisionApprovalMatch[2],
            approvedBy: parsed.data.approvedBy,
            ...(parsed.data.note ? { note: parsed.data.note } : {}),
          })
          return { state: result.state, result: result.approval }
        },
      })
      sendJson({
        response,
        status: 200,
        body: {
          featureId: bundle.feature.id,
          approval: mutated.result,
          revision: mutated.state.revision,
        },
      })
    },
  },
]
