import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { loadFeatureBundle } from '../../core/features/loadFeatureBundle/loadFeatureBundle'
import { loadFeatureDetail } from '../../core/features/loadFeatureDetail/loadFeatureDetail'
import { listFeatures } from '../../core/features/listFeatures/listFeatures'
import { validateFeature } from '../../core/validation/validateFeature/validateFeature'
import { bounded, safeTool, MAX_ITEMS } from './helpers'
import { registerTaskQueries, registerTaskContext } from './taskQueries/taskQueries'
import {
  registerRubricQueries,
  registerEvaluationQueries,
  registerDecisionQueries,
} from './reviewQueries/reviewQueries'

export type ReadToolContext = { server: McpServer; root: string }

export function registerReadTools(props: ReadToolContext): void {
  registerFeatureQueries(props)
  registerFeatureReadiness(props)
  registerTaskQueries(props)
  registerTaskContext(props)
  registerRubricQueries(props)
  registerEvaluationQueries(props)
  registerDecisionQueries(props)
}

function registerFeatureQueries(props: ReadToolContext): void {
  props.server.registerTool(
    'feature_list',
    {
      title: 'List features',
      description:
        'List discovered features with lifecycle, approval, task progress, blockers, and latest evaluation status.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () =>
      safeTool({
        run: async () => {
          const result = await listFeatures({ root: props.root })
          return {
            features: bounded({ items: result.features, limit: 200 }).items,
            invalid: result.invalid,
            diagnostics: bounded({ items: result.diagnostics, limit: MAX_ITEMS }),
          }
        },
      }),
  )

  props.server.registerTool(
    'feature_get',
    {
      title: 'Get feature',
      description:
        'Get the authoritative feature detail: discovery, requirements, tasks, rubrics, decisions, evaluations, validation findings, approvals, and repository comparison.',
      inputSchema: { featureId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const { detail } = await loadFeatureDetail({
            root: props.root,
            featureId: args.featureId,
            includeRepository: true,
          })
          return {
            feature: {
              ...detail,
              repository: detail.repository
                ? {
                    ...detail.repository,
                    architecture: {
                      nodes: bounded({
                        items: detail.repository.architecture.nodes,
                        limit: 200,
                      }).items,
                      edges: bounded({
                        items: detail.repository.architecture.edges,
                        limit: 300,
                      }).items,
                    },
                  }
                : undefined,
              validation: {
                ...detail.validation,
                findings: bounded({ items: detail.validation.findings, limit: 200 })
                  .items,
                errors: bounded({ items: detail.validation.errors, limit: 100 }).items,
                warnings: bounded({ items: detail.validation.warnings, limit: 100 })
                  .items,
              },
              tasks: bounded({ items: detail.tasks, limit: 200 }).items,
              evaluationRuns: bounded({ items: detail.evaluationRuns, limit: MAX_ITEMS })
                .items,
              productionRuns: bounded({ items: detail.productionRuns, limit: MAX_ITEMS })
                .items,
              regressionCases: bounded({
                items: detail.regressionCases,
                limit: MAX_ITEMS,
              }).items,
            },
          }
        },
      }),
  )

  props.server.registerTool(
    'feature_validate',
    {
      title: 'Validate feature',
      description:
        'Validate a feature definition, discovery, plan, approvals, execution state, and repository comparison. Returns stable finding codes.',
      inputSchema: { featureId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const { detail } = await loadFeatureDetail({
            root: props.root,
            featureId: args.featureId,
            includeRepository: true,
          })
          return {
            featureId: detail.summary.id,
            planVersion: detail.planVersion,
            approval: detail.approval,
            blocking: detail.validation.blocking,
            findings: bounded({ items: detail.validation.findings, limit: 200 }),
            errors: bounded({ items: detail.validation.errors, limit: 100 }),
            warnings: bounded({ items: detail.validation.warnings, limit: 100 }),
          }
        },
      }),
  )
}

function registerFeatureReadiness(props: ReadToolContext): void {
  props.server.registerTool(
    'feature_discovery_get',
    {
      title: 'Get product discovery',
      description:
        'Get the problem, target users, desired outcome, evidence, assumptions, open questions, success metrics, and discovery findings.',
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
          const validation = validateFeature({
            feature: bundle.feature,
            state: bundle.state,
            planVersion: bundle.planVersion,
            loaderDiagnostics: bundle.diagnostics,
          })
          return {
            featureId: bundle.feature.id,
            planVersion: bundle.planVersion,
            discovery: bundle.feature.discovery,
            requirements: bounded({ items: bundle.feature.requirements, limit: 200 })
              .items,
            acceptanceCriteria: bounded({
              items: bundle.feature.acceptanceCriteria,
              limit: 200,
            }).items,
            findings: bounded({
              items: validation.findings.filter(
                (finding) =>
                  finding.source === 'discovery' || finding.source === 'approval',
              ),
              limit: MAX_ITEMS,
            }),
            criticalUnvalidatedAssumptionIds: validation.criticalUnvalidatedAssumptionIds,
            blockingQuestionIds: validation.blockingQuestionIds,
          }
        },
      }),
  )

  props.server.registerTool(
    'feature_approval_get',
    {
      title: 'Get approval status',
      description:
        'Get plan approval status, approval history, required acknowledgements, and rubric approval status. Approval mutations are intentionally unavailable over MCP.',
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
          const validation = validateFeature({
            feature: bundle.feature,
            state: bundle.state,
            planVersion: bundle.planVersion,
            loaderDiagnostics: bundle.diagnostics,
          })
          return {
            featureId: bundle.feature.id,
            planVersion: bundle.planVersion,
            approval: validation.planApproval,
            approvalHistory: bundle.state.plan.approvals,
            requiredAcknowledgements: validation.criticalUnvalidatedAssumptionIds,
            blockingQuestionIds: validation.blockingQuestionIds,
            rubrics: validation.rubrics.rubrics.map((rubric) => ({
              rubricId: rubric.rubric.id,
              title: rubric.rubric.title,
              version: rubric.rubric.version,
              approved: rubric.approved,
              stale: rubric.stale,
              approval: rubric.approval,
            })),
          }
        },
      }),
  )
}
