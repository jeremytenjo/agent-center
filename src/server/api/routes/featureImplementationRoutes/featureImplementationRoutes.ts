import { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { loadFeatureDetail } from '../../../../core/features/loadFeatureDetail/loadFeatureDetail'
import { resolveAgentModelConfig } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { createFeatureAgent } from '../../../../core/agents/featureAgents/featureAgents'
import { mergeApprovedReview } from '../../../../core/agents/mergeReview/mergeReview'
import { approveMergeReview } from '../../../../core/agents/mergeReview/approveMergeReview/approveMergeReview'
import { approveAndMerge } from '../../../../core/agents/mergeReview/approveAndMerge/approveAndMerge'
import { listMergeReviews } from '../../../../core/agents/mergeReview/mergeReviewStore/mergeReviewStore'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

const mergeReviewActionBodySchema = z
  .object({
    approvedBy: z.string().trim().min(1).max(120),
    expectedPlanVersion: z.string().trim().min(1).max(120).optional(),
    expectedRevisionKey: z.string().trim().min(1).max(120).optional(),
  })
  .strict()

export const featureImplementationRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/merge-reviews$/,
    handle: async ({ response, options, match: mergeReviewList }) => {
      sendJson({
        response,
        status: 200,
        body: {
          reviews: await listMergeReviews({
            root: options.root,
            featureId: mergeReviewList[1],
          }),
        },
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/merge-reviews\/([A-Za-z0-9-]+)\/(approve|merge|approve-and-merge)$/,
    handle: async ({ request, response, options, match: mergeReviewAction }) => {
      const parsed = mergeReviewActionBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Identify who is approving the merge.',
        })
      const [, featureId, reviewId, action] = mergeReviewAction
      const input = {
        root: options.root,
        featureId,
        reviewId,
        approvedBy: parsed.data.approvedBy,
        ...(parsed.data.expectedPlanVersion
          ? { expectedPlanVersion: parsed.data.expectedPlanVersion }
          : {}),
        ...(parsed.data.expectedRevisionKey
          ? { expectedRevisionKey: parsed.data.expectedRevisionKey }
          : {}),
      }
      sendJson({
        response,
        status: 200,
        body:
          action === 'approve'
            ? await approveMergeReview(input)
            : action === 'approve-and-merge'
              ? await approveAndMerge(input)
              : await mergeApprovedReview(input),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/start-implementation$/,
    handle: async ({
      request,
      response,
      options,
      runner,
      match: startImplementationMatch,
    }) => {
      const featureId = startImplementationMatch[1]
      const rawBody = await readBody({ request })
      const parsed = z
        .object({
          modelId: z.string().trim().min(1).max(80).optional(),
          effort: z.string().trim().min(1).max(40).optional(),
        })
        .strict()
        .safeParse(rawBody ?? {})
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose a valid model or effort for the implementation agent.',
        })
      }
      const { detail } = await loadFeatureDetail({
        root: options.root,
        featureId,
        includeRepository: false,
      })
      if (detail.summary.status !== 'ready') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message:
            'Implementation can start only when the feature is ready and its plan is approved.',
        })
      }
      if (detail.feature.tasks.length === 0) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: 'This feature has no tasks to implement.',
        })
      }
      if (parsed.data.modelId) {
        const model = await resolveAgentModelConfig({
          root: options.root,
          id: parsed.data.modelId,
        }).catch(() => undefined)
        if (!model || model.id !== parsed.data.modelId) {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Choose an enabled model from Agent Center settings.',
          })
        }
      }
      const agents = await createFeatureAgent({
        root: options.root,
        featureId,
        requireNoExistingAgent: true,
        input: {
          name: 'Implementer',
          goal: `Implement the approved feature "${detail.feature.title}".`.slice(0, 500),
          ...(parsed.data.modelId ? { modelId: parsed.data.modelId } : {}),
          ...(parsed.data.effort ? { effort: parsed.data.effort } : {}),
        },
      })
      const agentId = agents.activeAgentId
      const message = [
        `Implement the approved feature "${detail.feature.title}" (${featureId}).`,
        '',
        'Follow `.agents/skills/feature-implementation/SKILL.md`. Start with `"$AC_CLI" task ready ' +
          featureId +
          ' --json`, claim the first ready task, implement it, complete it, and continue through the plan until every task is verified or a real blocker remains.',
        'Approve or merge only what the project lets agents decide (`features.autonomy`) or what the person handed to you, using `--agent-approved`; everything else appears as a button in this chat for the person. Report progress, files changed, tests run, and blockers in this conversation.',
      ].join('\n')
      try {
        await runner.sendFeature({ featureId, agentId, message })
        sendJson({ response, status: 200, body: { agentId, started: true } })
      } catch (error) {
        sendJson({
          response,
          status: 200,
          body: {
            agentId,
            started: false,
            error:
              error instanceof Error
                ? error.message
                : 'The implementation agent did not start.',
          },
        })
      }
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/tasks\/(T-\d{2,})\/launch$/,
    handle: async ({ response, runner, match: agentLaunch }) => {
      const result = await runner.launch({
        featureId: agentLaunch[1],
        taskId: agentLaunch[2],
      })
      sendJson({ response, status: 201, body: result })
    },
  },
]
