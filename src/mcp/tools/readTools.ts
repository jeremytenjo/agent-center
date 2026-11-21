import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import { buildTaskContext } from '../../core/context/buildTaskContext/buildTaskContext'
import { resolveDecisions } from '../../core/decisions/resolveDecisions/resolveDecisions'
import { FeatureManagerError, ERROR_CODES } from '../../core/errors/FeatureManagerError'
import { resolveEvaluationStatus } from '../../core/evaluation/resolveEvaluationStatus/resolveEvaluationStatus'
import { loadFeatureBundle } from '../../core/features/loadFeatureBundle/loadFeatureBundle'
import { loadFeatureDetail } from '../../core/features/loadFeatureDetail/loadFeatureDetail'
import { listFeatures } from '../../core/features/listFeatures/listFeatures'
import { resolveRubrics } from '../../core/rubrics/resolveRubrics/resolveRubrics'
import { validateFeature } from '../../core/validation/validateFeature/validateFeature'

import { bounded, safeTool } from './helpers'
import { resolveTaskBundleForTool } from './taskBundle'

const MAX_ITEMS = 100

export function registerReadTools(props: { server: McpServer; root: string }): void {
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

  props.server.registerTool(
    'task_list',
    {
      title: 'List tasks',
      description:
        'List tasks with readiness, dependencies, blockers, ownership, and file scope.',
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
            approved: validation.planApproval.approved,
            tasks: bounded({ items: validation.readiness.tasks, limit: 200 }).items,
            progress: validation.progress,
          }
        },
      }),
  )

  props.server.registerTool(
    'task_get',
    {
      title: 'Get task',
      description:
        'Get one task definition, execution state, readiness, dependencies, and blockers.',
      inputSchema: { taskId: z.string(), featureId: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const validation = validateFeature({
            feature: resolved.bundle.feature,
            state: resolved.bundle.state,
            planVersion: resolved.bundle.planVersion,
            loaderDiagnostics: resolved.bundle.diagnostics,
          })
          const readiness = validation.readiness.tasks.find(
            (task) => task.task.id === args.taskId,
          )
          if (!readiness) {
            throw new FeatureManagerError({
              code: ERROR_CODES.taskNotFound,
              message: `Task ${args.taskId} does not exist in feature ${resolved.featureId}.`,
            })
          }
          return {
            featureId: resolved.featureId,
            planVersion: resolved.bundle.planVersion,
            task: readiness,
          }
        },
      }),
  )

  props.server.registerTool(
    'task_ready',
    {
      title: 'List ready tasks',
      description:
        'List tasks whose dependencies and plan approval allow claiming, including parallelizable tasks.',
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
            approved: validation.planApproval.approved,
            ready: validation.readiness.readyTasks.map((task) => ({
              id: task.task.id,
              title: task.task.title,
              status: task.effectiveStatus,
              parallelizable: task.parallelizable,
              blockers: task.blockers,
              dependencies: task.dependencies,
            })),
            parallelizable: validation.readiness.parallelizableTasks.map(
              (task) => task.task.id,
            ),
          }
        },
      }),
  )

  props.server.registerTool(
    'task_context',
    {
      title: 'Get Task Context Package',
      description:
        'Get deterministic implementation context: what to build, why it matters, approved requirements, screens, files, decisions, rubric criteria, evaluations, and blockers.',
      inputSchema: { taskId: z.string(), featureId: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const { context } = buildTaskContext({
            feature: resolved.bundle.feature,
            state: resolved.bundle.state,
            planVersion: resolved.bundle.planVersion,
            taskId: args.taskId,
          })
          return { context }
        },
      }),
  )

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
            throw new FeatureManagerError({
              code: ERROR_CODES.evaluationNotFound,
              message: `Rubric ${args.rubricId} does not exist in feature ${bundle.feature.id}.`,
            })
          }
          return { featureId: bundle.feature.id, rubric }
        },
      }),
  )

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
            throw new FeatureManagerError({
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
            throw new FeatureManagerError({
              code: ERROR_CODES.decisionNotFound,
              message: `Decision ${args.decisionId} does not exist in feature ${args.featureId}.`,
            })
          }
          return { featureId: bundle.feature.id, decision }
        },
      }),
  )
}
