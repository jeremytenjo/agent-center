import { z } from 'zod'
import { resolveDecisions } from '../../../core/decisions/resolveDecisions/resolveDecisions'
import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'
import { resolveEvaluationStatus } from '../../../core/evaluation/resolveEvaluationStatus/resolveEvaluationStatus'
import { loadFeatureBundle } from '../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveRubrics } from '../../../core/rubrics/resolveRubrics/resolveRubrics'
import { bounded, safeTool, MAX_ITEMS } from '.././helpers'
import type { ReadToolContext } from '../readTools'
export function registerRubricQueries(props: ReadToolContext): void {
  props.server.registerTool(
    'rubric_list',
    {
      title: 'List rubrics',
      description:
        'List rubric criteria, critical flags, weights, evidence requirements, approval status, and version history.',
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
          const rubrics = resolveRubrics({ feature: bundle.feature, state: bundle.state })
          return {
            featureId: bundle.feature.id,
            planVersion: bundle.planVersion,
            rubrics: bounded({ items: rubrics.rubrics, limit: 50 }).items,
            unapprovedRubricIds: rubrics.unapprovedRubricIds,
            staleRubricIds: rubrics.staleRubricIds,
          }
        },
      }),
  )

  props.server.registerTool(
    'rubric_get',
    {
      title: 'Get rubric',
      description: 'Get one rubric with criteria and approval history.',
      inputSchema: { featureId: z.string(), rubricId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          const rubrics = resolveRubrics({ feature: bundle.feature, state: bundle.state })
          const rubric = rubrics.rubrics.find(
            (candidate) => candidate.rubric.id === args.rubricId,
          )
          if (!rubric) {
            throw new AgentCenterError({
              code: ERROR_CODES.evaluationNotFound,
              message: `Rubric ${args.rubricId} does not exist in feature ${bundle.feature.id}.`,
            })
          }
          return { featureId: bundle.feature.id, rubric }
        },
      }),
  )
}
export function registerEvaluationQueries(props: ReadToolContext): void {
  props.server.registerTool(
    'eval_list',
    {
      title: 'List evaluations',
      description:
        'List pre-release evaluation definitions and latest runs, harness metadata, regression cases, production evaluations, metric targets, and outcome assessments.',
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
          const resolved = resolveEvaluationStatus({
            feature: bundle.feature,
            state: bundle.state,
          })
          return {
            featureId: bundle.feature.id,
            planVersion: bundle.planVersion,
            overall: resolved.overall,
            hasCriticalFailure: resolved.hasCriticalFailure,
            evaluations: resolved.evaluations,
            productionEvaluations: resolved.productionEvaluations,
            evaluationRuns: bounded({
              items: [...bundle.state.evaluationRuns].sort((left, right) =>
                right.recordedAt.localeCompare(left.recordedAt),
              ),
              limit: MAX_ITEMS,
            }),
            productionRuns: bounded({
              items: [...bundle.state.productionRuns].sort((left, right) =>
                right.recordedAt.localeCompare(left.recordedAt),
              ),
              limit: MAX_ITEMS,
            }),
            regressionCases: bounded({
              items: [...bundle.state.regressionCases].sort((left, right) =>
                right.promotedAt.localeCompare(left.promotedAt),
              ),
              limit: MAX_ITEMS,
            }),
          }
        },
      }),
  )

  props.server.registerTool(
    'eval_get',
    {
      title: 'Get evaluation run',
      description:
        'Get a pre-release or production evaluation run with findings, evidence, harness metadata, and any regression cases promoted from it.',
      inputSchema: { featureId: z.string(), runId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          const run =
            bundle.state.evaluationRuns.find(
              (candidate) => candidate.runId === args.runId,
            ) ??
            bundle.state.productionRuns.find(
              (candidate) => candidate.runId === args.runId,
            )
          if (!run) {
            throw new AgentCenterError({
              code: ERROR_CODES.evaluationNotFound,
              message: `Run ${args.runId} does not exist in feature ${args.featureId}.`,
            })
          }
          return {
            featureId: bundle.feature.id,
            run,
            regressionCases: bundle.state.regressionCases.filter(
              (item) => item.sourceRunId === args.runId,
            ),
          }
        },
      }),
  )
}
export function registerDecisionQueries(props: ReadToolContext): void {
  props.server.registerTool(
    'decision_list',
    {
      title: 'List decisions',
      description:
        'List architectural decisions with context, alternatives, trade-offs, effective approval status, and supersession links.',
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
          const decisions = resolveDecisions({
            feature: bundle.feature,
            state: bundle.state,
          })
          return {
            featureId: bundle.feature.id,
            planVersion: bundle.planVersion,
            decisions: bounded({ items: decisions.decisions, limit: 100 }).items,
            drafts: bounded({ items: decisions.openDrafts, limit: 100 }).items,
            unapprovedDecisionIds: decisions.unapprovedDecisionIds,
          }
        },
      }),
  )

  props.server.registerTool(
    'decision_get',
    {
      title: 'Get decision',
      description:
        'Get one decision, its alternatives, trade-offs, approval record, and supersession state.',
      inputSchema: { featureId: z.string(), decisionId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          const decisions = resolveDecisions({
            feature: bundle.feature,
            state: bundle.state,
          })
          const decision = decisions.decisions.find(
            (candidate) => candidate.decision.id === args.decisionId,
          )
          if (!decision) {
            throw new AgentCenterError({
              code: ERROR_CODES.decisionNotFound,
              message: `Decision ${args.decisionId} does not exist in feature ${args.featureId}.`,
            })
          }
          return { featureId: bundle.feature.id, decision }
        },
      }),
  )
}
