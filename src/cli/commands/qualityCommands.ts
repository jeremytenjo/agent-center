import { readFile } from 'node:fs/promises'

import { approveRubric } from '../../core/approvals/approvePlan/approvePlan'
import { assertFeatureWritable } from '../../core/features/assertFeatureWritable/assertFeatureWritable'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
import {
  recordEvaluation,
  recordProductionRun,
} from '../../core/evaluation/recordEvaluation/recordEvaluation'
import { promoteEvaluationRun } from '../../core/evaluation/promoteEvaluationRun/promoteEvaluationRun'
import { resolveEvaluationStatus } from '../../core/evaluation/resolveEvaluationStatus/resolveEvaluationStatus'
import { loadFeatureBundle } from '../../core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../core/repositories/stateRepository/stateRepository'
import { resolveRubrics } from '../../core/rubrics/resolveRubrics/resolveRubrics'
import { getBooleanFlag, getStringFlag, type ParsedArgs } from '../parseArgs/parseArgs'
import { bulletList } from '../output/output'

import {
  evaluationRecordInputSchema,
  productionRecordInputSchema,
} from './qualityInput.schema'
import type { CommandContext, CommandResult } from './types'

function requireFeatureId(props: { args: ParsedArgs }): string {
  const id =
    props.args.positionals[2] ?? getStringFlag({ args: props.args, name: 'feature' })
  if (!id) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A feature id is required.',
    })
  }
  return id
}

function requireFlag(props: { args: ParsedArgs; name: string; hint: string }): string {
  const value = getStringFlag({ args: props.args, name: props.name })
  if (!value?.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Missing --${props.name}. ${props.hint}`,
    })
  }
  return value
}

async function readJsonInput(props: { args: ParsedArgs }): Promise<unknown> {
  const input = getStringFlag({ args: props.args, name: 'input' })
  if (!input) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'Missing --input <file|->. Provide a JSON object matching the documented schema.',
    })
  }
  const raw =
    input === '-'
      ? await new Promise<string>((resolve, reject) => {
          const chunks: Buffer[] = []
          process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk))
          process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
          process.stdin.on('error', reject)
        })
      : await readFile(input, 'utf8').catch((error: unknown) => {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: `Could not read --input ${input}: ${(error as Error).message}`,
          })
        })
  try {
    return JSON.parse(raw)
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `--input is not valid JSON: ${(error as Error).message}`,
    })
  }
}

export async function runRubricCommand(props: CommandContext): Promise<CommandResult> {
  const action = props.args.positionals[1]
  const featureId = requireFeatureId({ args: props.args })
  const bundle = await loadFeatureBundle({ root: props.root, featureId })
  assertFeatureWritable({ state: bundle.state, featureId: bundle.feature.id })

  if (action === 'list') {
    const rubrics = resolveRubrics({ feature: bundle.feature, state: bundle.state })
    return {
      data: {
        featureId,
        planVersion: bundle.planVersion,
        rubrics: rubrics.rubrics,
        approvedCriteria: rubrics.approvedCriteria,
        status: {
          unapprovedRubricIds: rubrics.unapprovedRubricIds,
          staleRubricIds: rubrics.staleRubricIds,
        },
      },
      human: [
        `Rubrics for ${bundle.feature.title} (${featureId})  plan ${bundle.planVersion}`,
        '',
        ...rubrics.rubrics.map((rubric) =>
          [
            `${rubric.rubric.id} v${rubric.rubric.version}  ${rubric.approved ? 'APPROVED' : rubric.stale ? 'STALE APPROVAL' : 'PENDING'}  ${rubric.rubric.title}`,
            ...rubric.criteria.map(
              (criterion) =>
                `  ${criterion.id}${criterion.critical ? ' [critical]' : ''}  weight ${criterion.weight}  ${criterion.description}`,
            ),
          ].join('\n'),
        ),
        '',
        `Approved by: ${bulletList({
          items: rubrics.rubrics
            .filter((rubric) => rubric.approval)
            .map(
              (rubric) =>
                `${rubric.rubric.id} by ${rubric.approval?.approvedBy} at ${rubric.approval?.approvedAt}`,
            ),
          empty: '(none)',
        })}`,
      ].join('\n'),
    }
  }

  if (action === 'approve') {
    if (!getBooleanFlag({ args: props.args, name: 'confirm-human' })) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          'Rubric approval requires --confirm-human. Agents must not self-approve success criteria.',
      })
    }
    const rubricId = requireFlag({
      args: props.args,
      name: 'rubric',
      hint: 'Provide the rubric id, for example RUB-01.',
    })
    const approvedBy = requireFlag({
      args: props.args,
      name: 'by',
      hint: 'Provide the human reviewer name.',
    })
    const note = getStringFlag({ args: props.args, name: 'note' })
    const mutated = await mutateFeatureState({
      activityRoot: props.root,
      featureId,
      stateFile: bundle.stateFile,
      mutate: (state) => {
        const result = approveRubric({
          feature: bundle.feature,
          state,
          planVersion: bundle.planVersion,
          rubricId,
          approvedBy,
          actor: getBooleanFlag({ args: props.args, name: 'agent-approved' })
            ? 'agent'
            : 'human',
          ...(note ? { note } : {}),
        })
        return { state: result.state, result: result.approval }
      },
    })
    return {
      data: {
        featureId,
        rubricId,
        approval: mutated.result,
        revision: mutated.state.revision,
      },
      human: `Approved ${rubricId} v${mutated.result.rubricVersion} by ${approvedBy}. State revision ${mutated.state.revision}.`,
    }
  }

  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `Unknown rubric command: ${action ?? '(missing)'}. Try: list, approve.`,
  })
}

export async function runEvaluationCommand(
  props: CommandContext,
): Promise<CommandResult> {
  const action = props.args.positionals[1]
  const featureId = requireFeatureId({ args: props.args })
  const bundle = await loadFeatureBundle({ root: props.root, featureId })
  assertFeatureWritable({ state: bundle.state, featureId: bundle.feature.id })

  if (action === 'list') {
    const resolved = resolveEvaluationStatus({
      feature: bundle.feature,
      state: bundle.state,
    })
    return {
      data: {
        featureId,
        planVersion: bundle.planVersion,
        overall: resolved.overall,
        hasCriticalFailure: resolved.hasCriticalFailure,
        evaluations: resolved.evaluations,
        productionEvaluations: resolved.productionEvaluations,
        evaluationRuns: bundle.state.evaluationRuns,
        productionRuns: bundle.state.productionRuns,
        regressionCases: bundle.state.regressionCases,
        latestRunAt: resolved.latestRunAt,
      },
      human: [
        `Evaluations for ${bundle.feature.title} (${featureId})  plan ${bundle.planVersion}`,
        `Overall: ${resolved.overall}  Critical failure: ${resolved.hasCriticalFailure ? 'yes' : 'no'}`,
        `Regression cases: ${bundle.state.regressionCases.length}`,
        '',
        ...resolved.evaluations.map(
          (evaluation) =>
            `${evaluation.id}  ${evaluation.latestResult.padEnd(8)} ${evaluation.title}  (${evaluation.runCount} run(s))${evaluation.remediationTaskIds.length ? `  remediation: ${evaluation.remediationTaskIds.join(', ')}` : ''}`,
        ),
        '',
        'Production evaluations:',
        ...resolved.productionEvaluations.map(
          (evaluation) =>
            `${evaluation.id}  ${evaluation.outcomeAssessment.padEnd(14)} ${evaluation.title}  target: ${evaluation.target}`,
        ),
      ].join('\n'),
    }
  }

  if (action === 'show') {
    const runId =
      props.args.positionals[2] ??
      requireFlag({ args: props.args, name: 'run', hint: 'Provide a run id.' })
    const run =
      bundle.state.evaluationRuns.find((candidate) => candidate.runId === runId) ??
      bundle.state.productionRuns.find((candidate) => candidate.runId === runId)
    if (!run) {
      throw new AgentCenterError({
        code: ERROR_CODES.evaluationNotFound,
        message: `Run ${runId} does not exist in feature ${featureId}.`,
      })
    }
    return {
      data: { featureId, run },
      human: JSON.stringify(run, null, 2),
    }
  }

  if (action === 'promote') return runEvaluationPromote({ props, featureId, bundle })

  if (action === 'record') return runEvaluationRecord({ props, featureId, bundle })

  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `Unknown eval command: ${action ?? '(missing)'}. Try: list, show, record, promote.`,
  })
}

export async function runProductionCommand(
  props: CommandContext,
): Promise<CommandResult> {
  const action = props.args.positionals[1]
  const featureId = requireFeatureId({ args: props.args })
  const bundle = await loadFeatureBundle({ root: props.root, featureId })
  assertFeatureWritable({ state: bundle.state, featureId: bundle.feature.id })

  if (action === 'list') {
    const resolved = resolveEvaluationStatus({
      feature: bundle.feature,
      state: bundle.state,
    })
    return {
      data: {
        featureId,
        planVersion: bundle.planVersion,
        productionEvaluations: resolved.productionEvaluations,
        productionRuns: bundle.state.productionRuns,
      },
      human: [
        `Production evaluations for ${bundle.feature.title} (${featureId})`,
        '',
        ...resolved.productionEvaluations.map(
          (evaluation) =>
            `${evaluation.id}  ${evaluation.outcomeAssessment.padEnd(14)} ${evaluation.title}\n  metric: ${evaluation.metricName}  target: ${evaluation.target}  runs: ${evaluation.runCount}`,
        ),
      ].join('\n'),
    }
  }

  if (action === 'promote') {
    const runId =
      props.args.positionals[3] ??
      requireFlag({ args: props.args, name: 'run', hint: 'Provide a run id.' })
    const promotedBy = requireFlag({
      args: props.args,
      name: 'by',
      hint: 'Provide the reviewer promoting the regression case.',
    })
    const command = requireFlag({
      args: props.args,
      name: 'command',
      hint: 'Provide the command that reproduces the failure and should pass after the fix.',
    })
    const caseId = getStringFlag({ args: props.args, name: 'case-id' })
    const title = getStringFlag({ args: props.args, name: 'title' })
    const note = getStringFlag({ args: props.args, name: 'note' })
    const expectedExitCodeRaw = getStringFlag({
      args: props.args,
      name: 'expected-exit-code',
    })
    const timeoutRaw = getStringFlag({ args: props.args, name: 'timeout-ms' })
    const expectedExitCode = expectedExitCodeRaw ? Number(expectedExitCodeRaw) : undefined
    const timeoutMs = timeoutRaw ? Number(timeoutRaw) : undefined
    if (expectedExitCode !== undefined && !Number.isInteger(expectedExitCode)) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: '--expected-exit-code must be an integer.',
      })
    }
    if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs <= 0)) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: '--timeout-ms must be a positive integer.',
      })
    }
    const result = await promoteEvaluationRun({
      feature: bundle.feature,
      stateFile: bundle.stateFile,
      runId,
      promotedBy,
      command,
      ...(caseId ? { caseId } : {}),
      ...(title ? { title } : {}),
      ...(expectedExitCode !== undefined ? { expectedExitCode } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(note ? { notes: note } : {}),
    })
    return {
      data: {
        featureId,
        regressionCase: result.regressionCase,
        revision: result.state.revision,
      },
      human: `Promoted ${result.regressionCase.caseId} from ${runId} (${result.regressionCase.observedResult}). Expected: ${result.regressionCase.expectedBehavior}. State revision ${result.state.revision}.`,
    }
  }

  if (action === 'record') {
    const raw = await readJsonInput({ args: props.args })
    const parsed = productionRecordInputSchema.safeParse(raw)
    if (!parsed.success) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: `Production run input failed validation: ${parsed.error.issues
          .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
          .join('; ')}`,
      })
    }
    const result = await recordProductionRun({
      feature: bundle.feature,
      stateFile: bundle.stateFile,
      planVersion: bundle.planVersion,
      productionEvaluationId: parsed.data.productionEvaluationId,
      recordedBy: parsed.data.recordedBy,
      measurementStart: parsed.data.measurementStart,
      measurementEnd: parsed.data.measurementEnd,
      metrics: parsed.data.metrics,
      outcomeAssessment: parsed.data.outcomeAssessment,
      findings: parsed.data.findings,
      evidence: parsed.data.evidence,
      ...(parsed.data.followUpDecision
        ? { followUpDecision: parsed.data.followUpDecision }
        : {}),
      ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
      ...(parsed.data.featureVersion
        ? { featureVersion: parsed.data.featureVersion }
        : {}),
      ...(parsed.data.deploymentRevision
        ? { deploymentRevision: parsed.data.deploymentRevision }
        : {}),
      ...(parsed.data.gitRevision ? { gitRevision: parsed.data.gitRevision } : {}),
      ...(parsed.data.runId ? { runId: parsed.data.runId } : {}),
    })
    return {
      data: { featureId, run: result.run, revision: result.state.revision },
      human: `Recorded production outcome ${result.run.outcomeAssessment} for ${result.run.productionEvaluationId} (${result.run.runId}). State revision ${result.state.revision}.`,
    }
  }

  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `Unknown production command: ${action ?? '(missing)'}. Try: list, record.`,
  })
}

async function runEvaluationPromote({
  props,
  featureId,
  bundle,
}: {
  props: CommandContext
  featureId: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
}): Promise<CommandResult> {
  const runId =
    props.args.positionals[3] ??
    requireFlag({ args: props.args, name: 'run', hint: 'Provide a run id.' })
  const promotedBy = requireFlag({
    args: props.args,
    name: 'by',
    hint: 'Provide the reviewer promoting the regression case.',
  })
  const command = requireFlag({
    args: props.args,
    name: 'command',
    hint: 'Provide the command that reproduces the failure and should pass after the fix.',
  })
  const caseId = getStringFlag({ args: props.args, name: 'case-id' })
  const title = getStringFlag({ args: props.args, name: 'title' })
  const note = getStringFlag({ args: props.args, name: 'note' })
  const expectedExitCodeRaw = getStringFlag({
    args: props.args,
    name: 'expected-exit-code',
  })
  const timeoutRaw = getStringFlag({ args: props.args, name: 'timeout-ms' })
  const expectedExitCode = expectedExitCodeRaw ? Number(expectedExitCodeRaw) : undefined
  const timeoutMs = timeoutRaw ? Number(timeoutRaw) : undefined
  if (expectedExitCode !== undefined && !Number.isInteger(expectedExitCode)) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: '--expected-exit-code must be an integer.',
    })
  }
  if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs <= 0)) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: '--timeout-ms must be a positive integer.',
    })
  }
  const result = await promoteEvaluationRun({
    feature: bundle.feature,
    stateFile: bundle.stateFile,
    runId,
    promotedBy,
    command,
    ...(caseId ? { caseId } : {}),
    ...(title ? { title } : {}),
    ...(expectedExitCode !== undefined ? { expectedExitCode } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(note ? { notes: note } : {}),
  })
  return {
    data: {
      featureId,
      regressionCase: result.regressionCase,
      revision: result.state.revision,
    },
    human: `Promoted ${result.regressionCase.caseId} from ${runId} (${result.regressionCase.observedResult}). Expected: ${result.regressionCase.expectedBehavior}. State revision ${result.state.revision}.`,
  }
}

async function runEvaluationRecord({
  props,
  featureId,
  bundle,
}: {
  props: CommandContext
  featureId: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
}): Promise<CommandResult> {
  const raw = await readJsonInput({ args: props.args })
  const parsed = evaluationRecordInputSchema.safeParse(raw)
  if (!parsed.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Evaluation input failed validation: ${parsed.error.issues
        .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
        .join('; ')}`,
    })
  }
  const result = await recordEvaluation({
    feature: bundle.feature,
    stateFile: bundle.stateFile,
    planVersion: bundle.planVersion,
    evaluationId: parsed.data.evaluationId,
    result: parsed.data.result,
    evaluatedBy: parsed.data.evaluatedBy,
    findings: parsed.data.findings,
    evidence: parsed.data.evidence,
    remediationTaskIds: parsed.data.remediationTaskIds,
    ...(parsed.data.score !== undefined ? { score: parsed.data.score } : {}),
    ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
    ...(parsed.data.gitRevision ? { gitRevision: parsed.data.gitRevision } : {}),
    ...(parsed.data.harness ? { harness: parsed.data.harness } : {}),
    ...(parsed.data.runId ? { runId: parsed.data.runId } : {}),
  })
  const harness = result.run.harness
  const harnessSummary = harness
    ? ` Harness: ${[harness.agent, harness.provider, harness.model].filter(Boolean).join(' / ') || 'unspecified'}.`
    : ''
  return {
    data: {
      featureId,
      run: result.run,
      revision: result.state.revision,
    },
    human: `Recorded ${result.run.result} for ${result.run.evaluationId} (${result.run.runId}). Evidence files: ${result.run.evidence.length}.${harnessSummary} State revision ${result.state.revision}.`,
  }
}
