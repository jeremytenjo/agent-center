import type { Route } from '../../../routeContext/routeContext'
import { readBody, sendJson } from '../../../http/http'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { loadFeatureDetail } from '../../../../../core/features/loadFeatureDetail/loadFeatureDetail'
import { mutateFeatureState } from '../../../../../core/repositories/stateRepository/stateRepository'
import {
  approvePlan,
  revokeCurrentRubricApprovals,
  approveRubric,
} from '../../../../../core/approvals/approvePlan/approvePlan'
import {
  removeOpenQuestion,
  answerOpenQuestion,
} from '../../../../../core/decisions/openQuestions/openQuestions'
import type { FeatureState, SectionApproval } from '../../../../../schemas/state.schema'
import { revokeSection } from '../../../../../core/approvals/approveSection/revokeSection'
import { approveSection } from '../../../../../core/approvals/approveSection/approveSection'
import { z } from 'zod'

export const planApprovalBodySchema = z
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

export const sectionApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

export const sectionRevokeBodySchema = z
  .object({
    confirmHuman: z.literal(true),
  })
  .strict()

export const questionAnswerBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    answer: z.string().min(1),
    resolvedBy: z.string().min(1),
  })
  .strict()

export const questionRemoveBodySchema = z
  .object({ confirmHuman: z.literal(true), removedBy: z.string().min(1).optional() })
  .strict()

export const rubricApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

export const featureApprovalRoutes: Route[] = [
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
]
