import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../core/features/loadFeatureBundle/loadFeatureBundle'
import { archiveFeature } from '../../core/features/archiveFeature/archiveFeature'
import { unarchiveFeature } from '../../core/features/unarchiveFeature/unarchiveFeature'
import { renameFeature } from '../../core/features/renameFeature/renameFeature'
import { loadFeatureDetail } from '../../core/features/loadFeatureDetail/loadFeatureDetail'
import { listFeatures } from '../../core/features/listFeatures/listFeatures'
import { mutateFeatureState } from '../../core/repositories/stateRepository/stateRepository'
import { validateFeature } from '../../core/validation/validateFeature/validateFeature'
import { approvePlan } from '../../core/approvals/approvePlan/approvePlan'
import { approveSection } from '../../core/approvals/approveSection/approveSection'
import type { FeatureSection } from '../../schemas/state.schema'
import {
  getBooleanFlag,
  getStringFlag,
  getStringFlags,
  type ParsedArgs,
} from '../parseArgs/parseArgs'
import { bulletList, formatFeatureList, section } from '../output/output'

import type { CommandContext, CommandResult } from './types'

function requireFeatureId(props: { args: ParsedArgs; position?: number }): string {
  const id = props.args.positionals[props.position ?? 2]
  if (!id) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A feature id is required. Example: ac feature show user-onboarding',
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

const SECTION_VALUES: FeatureSection[] = [
  'summary',
  'flow',
  'architecture',
  'tasks',
  'evals',
]

function resolveSections(props: { args: ParsedArgs }): FeatureSection[] {
  const requested = getStringFlags({ args: props.args, name: 'section' })
    .flatMap((value) => value.split(','))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
  if (requested.length === 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Name at least one section: --section <${SECTION_VALUES.join('|')}|all>.`,
    })
  }
  if (requested.includes('all')) return [...SECTION_VALUES]
  const sections = [...new Set(requested)]
  const unknown = sections.filter(
    (section) => !SECTION_VALUES.includes(section as FeatureSection),
  )
  if (unknown.length > 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Unknown section(s): ${unknown.join(', ')}. Valid sections: ${SECTION_VALUES.join(', ')}.`,
    })
  }
  return sections as FeatureSection[]
}

export async function runFeatureCommand(props: CommandContext): Promise<CommandResult> {
  const action = props.args.positionals[1]

  if (action === 'list') {
    const result = await listFeatures({ root: props.root })
    return {
      data: {
        features: result.features,
        invalid: result.invalid,
        diagnostics: result.diagnostics,
      },
      human: [
        formatFeatureList({ features: result.features, root: props.root }),
        result.invalid.length > 0
          ? `\nInvalid feature definitions:\n${bulletList({
              items: result.invalid.map(
                (feature) =>
                  `${feature.featureId}: ${feature.diagnostics.map((diagnostic) => diagnostic.message).join('; ')}`,
              ),
            })}`
          : '',
      ].join('\n'),
    }
  }

  if (action === 'show') {
    const featureId = requireFeatureId({ args: props.args })
    const { detail } = await loadFeatureDetail({
      root: props.root,
      featureId,
      includeRepository: !getBooleanFlag({ args: props.args, name: 'no-repository' }),
    })
    const summary = detail.summary
    return {
      data: { feature: detail },
      human: [
        `${summary.title} (${summary.id})`,
        `Status: ${summary.status}  Approval: ${
          summary.approval.approved
            ? 'approved'
            : summary.approval.stale
              ? 'stale'
              : 'pending'
        }  Plan: ${summary.planVersion}`,
        `Tasks: ${summary.taskProgress.verified}/${summary.taskProgress.total} verified  Evaluation: ${summary.latestEvaluation.overall}`,
        '',
        section({ title: 'Problem', body: detail.feature.discovery.problem }),
        '',
        section({
          title: 'Desired outcome',
          body: detail.feature.discovery.desiredOutcome,
        }),
        '',
        section({
          title: 'Blockers',
          body: bulletList({
            items: summary.blockers.map(
              (blocker) => `${blocker.code}: ${blocker.message}`,
            ),
            empty: '(none)',
          }),
        }),
        '',
        `Open the Agent Center UI for the seven detail tabs: Summary, Flow, Architecture, Tasks, Rubrics, Evals, Decisions.`,
      ].join('\n'),
    }
  }

  if (action === 'validate') {
    const featureId = requireFeatureId({ args: props.args })
    const { detail } = await loadFeatureDetail({
      root: props.root,
      featureId,
      includeRepository: true,
    })
    const validation = detail.validation
    return {
      data: {
        featureId,
        status: detail.summary.status,
        planVersion: detail.planVersion,
        approved: detail.approval.approved,
        blocking: validation.blocking,
        errors: validation.errors,
        warnings: validation.warnings,
        findings: validation.findings,
      },
      human: [
        `${featureId}  plan ${detail.planVersion}  approved=${detail.approval.approved}`,
        `${validation.errors.length} error(s), ${validation.warnings.length} warning(s)`,
        '',
        bulletList({
          items: validation.findings.map(
            (finding) =>
              `${finding.severity.toUpperCase()} ${finding.code} ${finding.entityId ?? ''}: ${finding.message}`,
          ),
          empty: 'No findings.',
        }),
      ].join('\n'),
    }
  }

  if (action === 'approval') {
    const featureId = requireFeatureId({ args: props.args })
    const { detail } = await loadFeatureDetail({
      root: props.root,
      featureId,
      includeRepository: true,
    })
    const validation = detail.validation
    const data = {
      featureId,
      status: detail.summary.status,
      planVersion: detail.planVersion,
      approval: detail.approval,
      approvalHistory: detail.approvalHistory,
      requiredAcknowledgements: validation.criticalUnvalidatedAssumptionIds,
      blockingQuestionIds: validation.blockingQuestionIds,
      rubrics: detail.rubrics.map((rubric) => ({
        id: rubric.rubric.id,
        version: rubric.rubric.version,
        approved: rubric.approved,
        stale: rubric.stale,
        approvedBy: rubric.approval?.approvedBy,
        approvedAt: rubric.approval?.approvedAt,
      })),
    }
    return {
      data,
      human: [
        `${featureId}  plan ${detail.planVersion}`,
        `Approved: ${detail.approval.approved ? 'yes' : 'no'}${
          detail.approval.stale ? ' (stale)' : ''
        }`,
        detail.approval.approvedBy
          ? `Approved by ${detail.approval.approvedBy} at ${detail.approval.approvedAt}`
          : 'No human approval for the current plan.',
        '',
        `Critical assumptions requiring acknowledgement: ${bulletList({
          items: validation.criticalUnvalidatedAssumptionIds,
          empty: '(none)',
        })}`,
        '',
        section({
          title: 'Rubrics',
          body: bulletList({
            items: detail.rubrics.map(
              (rubric) =>
                `${rubric.rubric.id} v${rubric.rubric.version}: ${
                  rubric.approved
                    ? 'approved'
                    : rubric.stale
                      ? 'stale approval'
                      : 'pending'
                }`,
            ),
          }),
        }),
      ].join('\n'),
    }
  }

  if (action === 'approve') {
    const featureId = requireFeatureId({ args: props.args })
    if (!getBooleanFlag({ args: props.args, name: 'confirm-human' })) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          'Plan approval requires --confirm-human. Only a human reviewer may approve success criteria.',
      })
    }
    const approvedBy = requireFlag({
      args: props.args,
      name: 'by',
      hint: 'Provide the human reviewer name.',
    })
    const checklist = {
      problemUnderstood: getBooleanFlag({ args: props.args, name: 'confirm-problem' }),
      usersIdentified: getBooleanFlag({ args: props.args, name: 'confirm-users' }),
      outcomeClear: getBooleanFlag({ args: props.args, name: 'confirm-outcome' }),
      worthBuilding: getBooleanFlag({ args: props.args, name: 'confirm-worth-building' }),
    }
    if (
      !checklist.problemUnderstood ||
      !checklist.usersIdentified ||
      !checklist.outcomeClear ||
      !checklist.worthBuilding
    ) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          'Confirm all four review statements before approving: --confirm-problem --confirm-users --confirm-outcome --confirm-worth-building.',
      })
    }

    const bundle = await loadFeatureBundle({ root: props.root, featureId })
    const { detail: approvalDetail } = await loadFeatureDetail({
      root: props.root,
      featureId,
      includeRepository: true,
    })
    const repositoryFindings = approvalDetail.validation.findings.filter(
      (finding) => finding.source === 'repository',
    )
    const acknowledged = getStringFlags({ args: props.args, name: 'acknowledge' })
    const note = getStringFlag({ args: props.args, name: 'note' })
    const mutated = await mutateFeatureState({
      activityRoot: props.root,
      featureId,
      stateFile: bundle.stateFile,
      mutate: (state) => {
        const result = approvePlan({
          feature: bundle.feature,
          state,
          planVersion: bundle.planVersion,
          approvedBy,
          actor: getBooleanFlag({ args: props.args, name: 'agent-approved' })
            ? 'agent'
            : 'human',
          ...(note ? { note } : {}),
          acknowledgedAssumptionIds: acknowledged,
          checklist,
          approveRubrics: !getBooleanFlag({ args: props.args, name: 'skip-rubrics' }),
          additionalFindings: repositoryFindings,
        })
        return { state: result.state, result }
      },
    })
    return {
      data: {
        featureId,
        planVersion: mutated.result.approval.planVersion,
        approval: mutated.result.approval,
        rubricApprovals: mutated.result.rubricApprovals,
        revision: mutated.state.revision,
      },
      human: `Approved ${featureId} plan ${mutated.result.approval.planVersion} by ${approvedBy}. ${mutated.result.rubricApprovals.length} rubric approval(s) recorded. State revision ${mutated.state.revision}.`,
    }
  }

  if (action === 'section-approve') {
    const featureId = requireFeatureId({ args: props.args })
    if (!getBooleanFlag({ args: props.args, name: 'confirm-human' })) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          'Section approval requires --confirm-human. Only a human reviewer may approve a plan section.',
      })
    }
    const approvedBy = requireFlag({
      args: props.args,
      name: 'by',
      hint: 'Provide the human reviewer name.',
    })
    const sections = resolveSections({ args: props.args })
    const note = getStringFlag({ args: props.args, name: 'note' })
    const bundle = await loadFeatureBundle({ root: props.root, featureId })
    const mutated = await mutateFeatureState({
      activityRoot: props.root,
      featureId,
      stateFile: bundle.stateFile,
      mutate: (state) => {
        let next = state
        const approvals = []
        for (const section of sections) {
          const result = approveSection({
            state: next,
            planVersion: bundle.planVersion,
            section,
            approvedBy,
            actor: getBooleanFlag({ args: props.args, name: 'agent-approved' })
              ? 'agent'
              : 'human',
            ...(note ? { note } : {}),
          })
          next = result.state
          approvals.push(result.approval)
        }
        return { state: next, result: { approvals } }
      },
    })
    return {
      data: {
        featureId,
        planVersion: bundle.planVersion,
        approvals: mutated.result.approvals,
        revision: mutated.state.revision,
      },
      human: `Approved ${sections.length} section(s) for ${featureId} plan ${bundle.planVersion} by ${approvedBy}: ${sections.join(', ')}. State revision ${mutated.state.revision}.`,
    }
  }

  if (action === 'archive' || action === 'unarchive') {
    const featureId = requireFeatureId({ args: props.args })
    const by = requireFlag({
      args: props.args,
      name: 'by',
      hint: 'Provide the human who owns the archive decision.',
    })
    const reason = requireFlag({
      args: props.args,
      name: 'reason',
      hint: 'Explain why the feature is archived or resumed.',
    })
    const result =
      action === 'archive'
        ? await archiveFeature({ root: props.root, featureId, by, reason })
        : await unarchiveFeature({ root: props.root, featureId, by, reason })
    return {
      data: { featureId, status: result.status, revision: result.state.revision },
      human:
        action === 'archive'
          ? `Archived ${featureId} by ${by}. It is read-only until a human unarchives it. State revision ${result.state.revision}.`
          : `Unarchived ${featureId} by ${by}. State revision ${result.state.revision}.`,
    }
  }

  if (action === 'rename') {
    const featureId = requireFeatureId({ args: props.args })
    const title = requireFlag({
      args: props.args,
      name: 'title',
      hint: 'Provide the new feature title.',
    })
    const result = await renameFeature({ root: props.root, featureId, title })
    return {
      data: result,
      human: [
        `Renamed ${featureId} to "${result.title}" at plan ${result.planVersion}.`,
        result.changedSections.length
          ? `Changed: ${result.changedSections.join(', ')}. Re-approval is required.`
          : 'No approved sections changed.',
      ].join(' '),
    }
  }

  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `Unknown feature command: ${action ?? '(missing)'}. Try: list, show, validate, approval, approve, section-approve, rename, archive, unarchive.`,
  })
}

export async function runDiscoveryCommand(props: CommandContext): Promise<CommandResult> {
  const action = props.args.positionals[1]
  if (action !== 'show') {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Unknown discovery command: ${action ?? '(missing)'}. Try: ac discovery show <feature-id>.`,
    })
  }
  const featureId = requireFeatureId({ args: props.args })
  const bundle = await loadFeatureBundle({ root: props.root, featureId })
  const validation = validateFeature({
    feature: bundle.feature,
    state: bundle.state,
    planVersion: bundle.planVersion,
    loaderDiagnostics: bundle.diagnostics,
  })
  const discoveryFindings = validation.findings.filter(
    (finding) => finding.source === 'discovery' || finding.source === 'approval',
  )
  return {
    data: {
      featureId,
      discovery: bundle.feature.discovery,
      requirements: bundle.feature.requirements,
      acceptanceCriteria: bundle.feature.acceptanceCriteria,
      findings: discoveryFindings,
      criticalUnvalidatedAssumptionIds: validation.criticalUnvalidatedAssumptionIds,
      blockingQuestionIds: validation.blockingQuestionIds,
    },
    human: [
      `Problem\n${bundle.feature.discovery.problem}`,
      '',
      `Target users\n${bulletList({ items: bundle.feature.discovery.targetUsers })}`,
      '',
      `Desired outcome\n${bundle.feature.discovery.desiredOutcome}`,
      '',
      `Evidence\n${bulletList({
        items: bundle.feature.discovery.evidence.map(
          (evidence) => `${evidence.id} (${evidence.type}): ${evidence.description}`,
        ),
        empty: '(no evidence recorded)',
      })}`,
      '',
      `Assumptions\n${bulletList({
        items: bundle.feature.discovery.assumptions.map(
          (assumption) =>
            `${assumption.id} [${assumption.status}/${assumption.impact}]: ${assumption.description}`,
        ),
      })}`,
      '',
      `Open questions\n${bulletList({
        items: bundle.feature.discovery.openQuestions.map(
          (question) =>
            `${question.id} [${question.status}${question.blocking ? ', blocking' : ''}]: ${question.question}`,
        ),
      })}`,
    ].join('\n'),
  }
}
