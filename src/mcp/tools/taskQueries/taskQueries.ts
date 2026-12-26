import { resolveHighRiskPaths } from '../../../core/tasks/deriveTaskRisk/deriveTaskRisk'
import { z } from 'zod'
import { buildTaskContext } from '../../../core/context/buildTaskContext/buildTaskContext'
import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { validateFeature } from '../../../core/validation/validateFeature/validateFeature'
import { bounded, safeTool } from '../helpers'
import { resolveTaskBundleForTool } from '../taskBundle'
import type { ReadToolContext } from '../readTools'
export function registerTaskQueries(props: ReadToolContext): void {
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
            throw new AgentCenterError({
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
}
export function registerTaskContext(props: ReadToolContext): void {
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
            highRiskPaths: await resolveHighRiskPaths({ root: props.root }),
          })
          return { context }
        },
      }),
  )
}
