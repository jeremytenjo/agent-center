import { z } from 'zod'
import type { FeatureState, SectionApproval } from '../../../../schemas/state.schema'
import { approveDecision } from '../../../../core/approvals/approveDecision/approveDecision'
import { resolvePlanApproval } from '../../../../core/approvals/resolvePlanApproval/resolvePlanApproval'
import {
  acceptDecisionDraft,
  previewPlanImpact,
  proposeDecisionDraft,
  rejectDecisionDraft,
} from '../../../../core/decisions/decisionDrafts/decisionDrafts'
import {
  answerOpenQuestion,
  removeOpenQuestion,
} from '../../../../core/decisions/openQuestions/openQuestions'
import { changedPlanSections } from '../../../../core/version/computePlanSections/computePlanSections'
import { decisionDraftInputSchema } from '../../../../schemas/decisionDraft.schema'
import {
  approvePlan,
  approveRubric,
  revokeCurrentRubricApprovals,
} from '../../../../core/approvals/approvePlan/approvePlan'
import { approveSection } from '../../../../core/approvals/approveSection/approveSection'
import { revokeSection } from '../../../../core/approvals/approveSection/revokeSection'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { renameFeature } from '../../../../core/features/renameFeature/renameFeature'
import { loadFeatureDetail } from '../../../../core/features/loadFeatureDetail/loadFeatureDetail'
import { mutateFeatureState } from '../../../../core/repositories/stateRepository/stateRepository'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

const planApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
    acknowledgedAssumptionIds: z.array(z.string()).default([]),
    approveRubrics: z.boolean().default(true),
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

const sectionApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

const sectionRevokeBodySchema = z
  .object({
    confirmHuman: z.literal(true),
  })
  .strict()

const questionAnswerBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    answer: z.string().min(1),
    resolvedBy: z.string().min(1),
  })
  .strict()

const questionRemoveBodySchema = z
  .object({ confirmHuman: z.literal(true), removedBy: z.string().min(1).optional() })
  .strict()

const decisionDraftCreateBodySchema = decisionDraftInputSchema
  .extend({ authoredBy: z.string().min(1).optional() })
  .strict()

const decisionDraftAcceptBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    acceptedBy: z.string().min(1),
    approve: z.boolean().optional(),
    note: z.string().optional(),
  })
  .strict()

const decisionDraftRejectBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    reviewedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

const rubricApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

const decisionApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

const renameFeatureBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160),
  })
  .strict()

export const featurePlanRoutes: Route[] = [
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/approve$/,
    handle: async ({ request, response, options, match: planApprovalMatch }) => {
      const parsed = planApprovalBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: `Approval request failed validation: ${parsed.error.issues
            .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
            .join('; ')}`,
        })
      }
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: planApprovalMatch[1],
      })
      const { detail: approvalDetail } = await loadFeatureDetail({
        root: options.root,
        featureId: planApprovalMatch[1],
        includeRepository: true,
      })
      const repositoryFindings = approvalDetail.validation.findings.filter(
        (finding) => finding.source === 'repository',
      )
      const mutated = await mutateFeatureState({
        activityRoot: options.root,
        featureId: bundle.feature.id,
        stateFile: bundle.stateFile,
        mutate: (state) => {
          const result = approvePlan({
            feature: bundle.feature,
            state,
            planVersion: bundle.planVersion,
            approvedBy: parsed.data.approvedBy,
            ...(parsed.data.note ? { note: parsed.data.note } : {}),
            acknowledgedAssumptionIds: parsed.data.acknowledgedAssumptionIds,
            checklist: parsed.data.checklist,
            approveRubrics: parsed.data.approveRubrics,
            additionalFindings: repositoryFindings,
          })
          return { state: result.state, result }
        },
      })
      sendJson({
        response,
        status: 200,
        body: {
          featureId: bundle.feature.id,
          planVersion: mutated.result.approval.planVersion,
          approval: mutated.result.approval,
          rubricApprovals: mutated.result.rubricApprovals,
          revision: mutated.state.revision,
        },
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/questions\/(Q-\d{2,})\/(answer|remove)$/,
    handle: async ({ request, response, options, match: questionMatch }) => {
      const action = questionMatch[3]
      const body = await readBody({ request })
      const parsed =
        action === 'remove'
          ? questionRemoveBodySchema.safeParse(body)
          : questionAnswerBodySchema.safeParse(body)
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Question changes require confirmHuman: true and valid fields.',
        })
      }
      const featureId = questionMatch[1]
      const questionId = questionMatch[2]
      if (action === 'remove') {
        const removedBy =
          (parsed.data as { removedBy?: string }).removedBy?.trim() || 'human'
        const result = await removeOpenQuestion({
          root: options.root,
          featureId,
          questionId,
          removedBy,
        })
        sendJson({
          response,
          status: 200,
          body: {
            featureId,
            planVersion: result.planVersion,
            questions: result.questions,
          },
        })
        return
      }
      const data = parsed.data as { answer: string; resolvedBy: string }
      const result = await answerOpenQuestion({
        root: options.root,
        featureId,
        questionId,
        answer: data.answer,
        resolvedBy: data.resolvedBy,
      })
      sendJson({
        response,
        status: 200,
        body: {
          featureId,
          planVersion: result.planVersion,
          questions: result.questions,
        },
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/sections\/(summary|flow|architecture|tasks|evals)\/(approve|revoke)$/,
    handle: async ({ request, response, options, match: sectionApprovalMatch }) => {
      const action = sectionApprovalMatch[3]
      const body = await readBody({ request })
      const parsed =
        action === 'revoke'
          ? sectionRevokeBodySchema.safeParse(body)
          : sectionApprovalBodySchema.safeParse(body)
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Section approval requires confirmHuman: true and an approver name.',
        })
      }
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: sectionApprovalMatch[1],
      })
      const section = sectionApprovalMatch[2] as
        | 'summary'
        | 'flow'
        | 'architecture'
        | 'tasks'
        | 'evals'
      const approvedBy =
        action === 'approve' && 'approvedBy' in parsed.data
          ? String(parsed.data.approvedBy)
          : undefined
      const note =
        action === 'approve' && 'note' in parsed.data
          ? String(parsed.data.note)
          : undefined
      const mutated = await mutateFeatureState({
        activityRoot: options.root,
        featureId: bundle.feature.id,
        stateFile: bundle.stateFile,
        mutate: (
          state,
        ): {
          state: FeatureState
          result: { approval?: SectionApproval; revoked: boolean }
        } => {
          if (action === 'revoke') {
            const result = revokeSection({
              state,
              planVersion: bundle.planVersion,
              section,
            })
            return { state: result.state, result: { revoked: result.revoked } }
          }
          const result = approveSection({
            state,
            planVersion: bundle.planVersion,
            section,
            approvedBy: approvedBy ?? '',
            ...(note ? { note } : {}),
          })
          return {
            state: result.state,
            result: { approval: result.approval, revoked: false },
          }
        },
      })
      sendJson({
        response,
        status: 200,
        body: {
          featureId: bundle.feature.id,
          result: mutated.result,
          revision: mutated.state.revision,
        },
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/rubrics\/revoke$/,
    handle: async ({ request, response, options, match: rubricRevokeMatch }) => {
      const parsed = sectionRevokeBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Rubric revocation requires confirmHuman: true.',
        })
      }
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: rubricRevokeMatch[1],
      })
      const mutated = await mutateFeatureState({
        activityRoot: options.root,
        featureId: bundle.feature.id,
        stateFile: bundle.stateFile,
        mutate: (state) => {
          const result = revokeCurrentRubricApprovals({
            feature: bundle.feature,
            state,
          })
          return { state: result.state, result: result.revoked }
        },
      })
      sendJson({
        response,
        status: 200,
        body: { revoked: mutated.result, revision: mutated.state.revision },
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/rubrics\/(RUB-\d{2,})\/approve$/,
    handle: async ({ request, response, options, match: rubricApprovalMatch }) => {
      const parsed = rubricApprovalBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Rubric approval requires confirmHuman: true and an approver name.',
        })
      }
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: rubricApprovalMatch[1],
      })
      const mutated = await mutateFeatureState({
        activityRoot: options.root,
        featureId: bundle.feature.id,
        stateFile: bundle.stateFile,
        mutate: (state) => {
          const result = approveRubric({
            feature: bundle.feature,
            state,
            planVersion: bundle.planVersion,
            rubricId: rubricApprovalMatch[2],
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
          approve: parsed.data.approve === true,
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
