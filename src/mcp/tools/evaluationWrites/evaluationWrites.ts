import { z } from 'zod'
import { loadFeatureBundle } from '../../../core/features/loadFeatureBundle/loadFeatureBundle'
import {
  recordEvaluation,
  recordProductionRun,
} from '../../../core/evaluation/recordEvaluation/recordEvaluation'
import { promoteEvaluationRun } from '../../../core/evaluation/promoteEvaluationRun/promoteEvaluationRun'
import {
  evaluationRecordInputSchema,
  productionRecordInputSchema,
} from '../../../cli/commands/qualityInput.schema'
import { safeTool } from '.././helpers'
import type { MutationToolContext } from '../mutationTools'
export function registerEvaluationWrites(props: MutationToolContext): void {
  props.server.registerTool(
    'eval_record',
    {
      title: 'Record evaluation run',
      description:
        'Append a pre-release evaluation run with findings, evidence, and rubric versions. Passing results require the declared evidence.',
      inputSchema: evaluationRecordInputSchema.extend({ featureId: z.string() }).shape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const featureId = args.featureId
          const bundle = await loadFeatureBundle({ root: props.root, featureId })
          const result = await recordEvaluation({
            feature: bundle.feature,
            stateFile: bundle.stateFile,
            planVersion: bundle.planVersion,
            evaluationId: args.evaluationId,
            result: args.result,
            evaluatedBy: args.evaluatedBy,
            findings: args.findings,
            evidence: args.evidence,
            remediationTaskIds: args.remediationTaskIds,
            ...(args.score !== undefined ? { score: args.score } : {}),
            ...(args.notes ? { notes: args.notes } : {}),
            ...(args.gitRevision ? { gitRevision: args.gitRevision } : {}),
            ...(args.harness ? { harness: args.harness } : {}),
            ...(args.runId ? { runId: args.runId } : {}),
          })
          return {
            featureId,
            run: result.run,
            revision: result.state.revision,
          }
        },
      }),
  )

  props.server.registerTool(
    'eval_promote',
    {
      title: 'Promote evaluation run to regression case',
      description:
        'Freeze a failing, partial, blocked, or inconclusive run into a durable regression case. Passing runs are rejected.',
      inputSchema: {
        featureId: z.string(),
        runId: z.string(),
        promotedBy: z.string(),
        command: z.string(),
        caseId: z.string().optional(),
        expectedExitCode: z.number().int().optional(),
        timeoutMs: z.number().int().positive().optional(),
        title: z.string().optional(),
        notes: z.string().optional(),
        expectedRevision: z.number().int().nonnegative().optional(),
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
          const result = await promoteEvaluationRun({
            feature: bundle.feature,
            stateFile: bundle.stateFile,
            runId: args.runId,
            promotedBy: args.promotedBy,
            command: args.command,
            ...(args.caseId ? { caseId: args.caseId } : {}),
            ...(args.expectedExitCode !== undefined
              ? { expectedExitCode: args.expectedExitCode }
              : {}),
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
            ...(args.title ? { title: args.title } : {}),
            ...(args.notes ? { notes: args.notes } : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: args.expectedRevision }
              : {}),
          })
          return {
            featureId: args.featureId,
            regressionCase: result.regressionCase,
            revision: result.state.revision,
          }
        },
      }),
  )

  props.server.registerTool(
    'production_record',
    {
      title: 'Record production evaluation',
      description:
        'Append a production evaluation run with observed metrics, evidence, and outcome assessment. Do not claim an outcome without observed data.',
      inputSchema: productionRecordInputSchema.extend({ featureId: z.string() }).shape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const featureId = args.featureId
          const bundle = await loadFeatureBundle({ root: props.root, featureId })
          const result = await recordProductionRun({
            feature: bundle.feature,
            stateFile: bundle.stateFile,
            planVersion: bundle.planVersion,
            productionEvaluationId: args.productionEvaluationId,
            recordedBy: args.recordedBy,
            measurementStart: args.measurementStart,
            measurementEnd: args.measurementEnd,
            metrics: args.metrics,
            outcomeAssessment: args.outcomeAssessment,
            findings: args.findings,
            evidence: args.evidence,
            ...(args.followUpDecision ? { followUpDecision: args.followUpDecision } : {}),
            ...(args.notes ? { notes: args.notes } : {}),
            ...(args.featureVersion ? { featureVersion: args.featureVersion } : {}),
            ...(args.deploymentRevision
              ? { deploymentRevision: args.deploymentRevision }
              : {}),
            ...(args.gitRevision ? { gitRevision: args.gitRevision } : {}),
            ...(args.runId ? { runId: args.runId } : {}),
          })
          return { featureId, run: result.run, revision: result.state.revision }
        },
      }),
  )
}
