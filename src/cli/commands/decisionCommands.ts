import { approveDecision } from '../../core/approvals/approveDecision/approveDecision'
import { withApprovalAuthority } from '../../core/approvals/approvalAuthority/approvalAuthority'
import { assertFeatureWritable } from '../../core/features/assertFeatureWritable/assertFeatureWritable'
import {
  acceptDecisionDraft,
  previewPlanImpact,
  proposeDecisionDraft,
  rejectDecisionDraft,
  withdrawDecisionDraft,
} from '../../core/decisions/decisionDrafts/decisionDrafts'
import { buildDecisionDossier } from '../../core/decisions/decisionDossier/decisionDossier'
import { resolveDecisions } from '../../core/decisions/resolveDecisions/resolveDecisions'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../core/repositories/stateRepository/stateRepository'
import { decisionDraftInputSchema } from '../../schemas/decisionDraft.schema'
import { getBooleanFlag, getStringFlag } from '../parseArgs/parseArgs'
import { bulletList, section } from '../output/output'

import {
  readJsonInput,
  requireFeatureId,
  requireFlag,
  resolveApprover,
  resolveAuthor,
} from './common'
import type { CommandContext, CommandResult } from './types'

function parseDraftInput(
  value: unknown,
): ReturnType<typeof decisionDraftInputSchema.parse> {
  const parsed = decisionDraftInputSchema.safeParse(value)
  if (!parsed.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Decision input is invalid: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'input'} ${issue.message}`)
        .join('; ')}`,
      details: { issues: parsed.error.issues },
    })
  }
  return parsed.data
}

function humanList(items: string[], empty: string): string {
  return bulletList({ items, empty })
}

export async function runDecisionCommand(props: CommandContext): Promise<CommandResult> {
  const action = props.args.positionals[1]
  const featureId = requireFeatureId({ args: props.args })
  const bundle = await loadFeatureBundle({ root: props.root, featureId })
  assertFeatureWritable({ state: bundle.state, featureId: bundle.feature.id })
  const resolved = resolveDecisions({ feature: bundle.feature, state: bundle.state })

  if (action === 'list') return runDecisionList({ featureId, bundle, resolved })

  if (action === 'show') return runDecisionShow({ props, featureId, resolved })

  if (action === 'dossier') return runDecisionDossier({ featureId, bundle })

  if (action === 'propose' || action === 'supersede')
    return runDecisionPropose({ props, action, featureId, bundle })

  if (action === 'withdraw') {
    const draftId = requireFlag({
      args: props.args,
      name: 'draft',
      hint: 'Provide the draft id.',
    })
    const author = resolveAuthor({ args: props.args })
    const mutated = await mutateFeatureState({
      activityRoot: props.root,
      featureId,
      stateFile: bundle.stateFile,
      mutate: (state) => ({
        state: withdrawDecisionDraft({ state, draftId, authorId: author.id }),
        result: draftId,
      }),
    })
    return {
      data: { featureId, draftId, revision: mutated.state.revision },
      human: `Withdrew draft ${draftId}.`,
    }
  }

  if (action === 'reject') {
    const draftId = requireFlag({
      args: props.args,
      name: 'draft',
      hint: 'Provide the draft id.',
    })
    const approver = resolveApprover({
      args: props.args,
      action: 'Rejecting a decision draft',
    })
    const reviewedBy = approver.by
    const note = getStringFlag({ args: props.args, name: 'note' })
    const mutated = await withApprovalAuthority({
      root: props.root,
      featureId,
      approver,
      kind: 'decisions',
      target: draftId,
      run: () =>
        mutateFeatureState({
          activityRoot: props.root,
          featureId,
          stateFile: bundle.stateFile,
          mutate: (state) => {
            const result = rejectDecisionDraft({
              state,
              draftId,
              reviewedBy,
              ...(note ? { note } : {}),
            })
            return { state: result.state, result: result.draft }
          },
        }),
    })
    return {
      data: { featureId, draft: mutated.result, revision: mutated.state.revision },
      human: `Rejected draft ${draftId} by ${reviewedBy}.`,
    }
  }

  if (action === 'accept') return runDecisionAccept({ props, featureId })

  if (action === 'approve') return runDecisionApprove({ props, featureId, bundle })

  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `Unknown decision command: ${action ?? '(missing)'}. Try: list, show, dossier, propose, supersede, withdraw, reject, accept, approve.`,
  })
}

async function runDecisionList({
  featureId,
  bundle,
  resolved,
}: {
  featureId: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
  resolved: ReturnType<typeof resolveDecisions>
}): Promise<CommandResult> {
  return {
    data: {
      featureId,
      planVersion: bundle.planVersion,
      decisions: resolved.decisions,
      drafts: resolved.drafts,
      unapprovedDecisionIds: resolved.unapprovedDecisionIds,
    },
    human: [
      `Decisions for ${bundle.feature.title} (${featureId})  plan ${bundle.planVersion}`,
      '',
      ...resolved.decisions.map((decision) =>
        [
          `${decision.decision.id}  ${decision.effectiveStatus.toUpperCase()}  ${decision.decision.title}${decision.authoredStatus !== decision.effectiveStatus ? `  (authored ${decision.authoredStatus})` : ''}`,
          `  Decision: ${decision.decision.decision}`,
          `  Rationale: ${decision.decision.rationale}`,
          decision.approval
            ? `  Approved by ${decision.approval.approvedBy} at ${decision.approval.approvedAt}`
            : '  Not approved',
        ].join('\n'),
      ),
      '',
      'Drafts:',
      humanList(
        resolved.openDrafts.map(
          (draft) =>
            `${draft.id} by ${draft.author.id} (${draft.author.type}) based on ${draft.basedOnPlanVersion}${draft.supersedes ? `, supersedes ${draft.supersedes}` : ''} — ${draft.content.title}`,
        ),
        '(none)',
      ),
    ].join('\n'),
  }
}

async function runDecisionShow({
  props,
  featureId,
  resolved,
}: {
  props: CommandContext
  featureId: string
  resolved: ReturnType<typeof resolveDecisions>
}): Promise<CommandResult> {
  const decisionId =
    props.args.positionals[2] ??
    requireFlag({ args: props.args, name: 'decision', hint: 'Provide a decision id.' })
  const decision = resolved.decisions.find(
    (candidate) => candidate.decision.id === decisionId,
  )
  if (!decision) {
    throw new AgentCenterError({
      code: ERROR_CODES.decisionNotFound,
      message: `Decision ${decisionId} does not exist in feature ${featureId}.`,
    })
  }
  return {
    data: { featureId, decision },
    human: [
      `${decision.decision.id}  ${decision.effectiveStatus.toUpperCase()}  ${decision.decision.title}`,
      '',
      section({ title: 'Context', body: decision.decision.context }),
      '',
      section({ title: 'Decision', body: decision.decision.decision }),
      '',
      section({
        title: 'Alternatives',
        body: humanList(
          decision.decision.alternatives.map(
            (alternative) =>
              `${alternative.option}: ${alternative.rationale}${alternative.tradeoffs ? ` (trade-offs: ${alternative.tradeoffs})` : ''}`,
          ),
          '(none)',
        ),
      }),
      '',
      section({ title: 'Rationale', body: decision.decision.rationale }),
      '',
      section({
        title: 'Trade-offs',
        body: humanList(decision.decision.tradeoffs, '(none)'),
      }),
    ].join('\n'),
  }
}

async function runDecisionDossier({
  featureId,
  bundle,
}: {
  featureId: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
}): Promise<CommandResult> {
  const dossier = buildDecisionDossier({
    feature: bundle.feature,
    state: bundle.state,
    planVersion: bundle.planVersion,
  })
  return {
    data: dossier,
    human: [
      `Decision dossier for ${featureId}  plan ${dossier.planVersion}`,
      `Approval: ${dossier.approval.approved ? 'approved' : 'not approved'}${dossier.approval.stale ? ' (stale)' : ''}${dossier.approval.changedSections.length ? ` — changed: ${dossier.approval.changedSections.join(', ')}` : ''}`,
      '',
      ...dossier.decisions.map(
        (decision) =>
          `${decision.id}  ${decision.effectiveStatus.toUpperCase()}  ${decision.title}\n  ${decision.decision}`,
      ),
      '',
      `Open drafts: ${dossier.drafts.map((draft) => `${draft.id} by ${draft.author}`).join(', ') || '(none)'}`,
      `Open questions: ${dossier.openQuestions.map((question) => `${question.id}${question.blocking ? ' [blocking]' : ''}`).join(', ') || '(none)'}`,
    ].join('\n'),
  }
}

async function runDecisionPropose({
  props,
  action,
  featureId,
  bundle,
}: {
  props: CommandContext
  action: string
  featureId: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
}): Promise<CommandResult> {
  const input = parseDraftInput(await readJsonInput({ args: props.args }))
  const from = getStringFlag({ args: props.args, name: 'from' })
  if (action === 'supersede' && !from) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Missing --from <decision-id>.',
    })
  }
  const withSupersede = from ? { ...input, supersedes: from } : input
  const author = resolveAuthor({ args: props.args })
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId,
    stateFile: bundle.stateFile,
    mutate: (state) => {
      const result = proposeDecisionDraft({
        feature: bundle.feature,
        state,
        input: withSupersede,
        author,
        planVersion: bundle.planVersion,
      })
      return { state: result.state, result: result.draft }
    },
  })
  const impact = previewPlanImpact({
    feature: bundle.feature,
    state: { ...bundle.state, decisions: { ...mutated.state.decisions } },
    draft: mutated.result,
  })
  return {
    data: {
      featureId,
      draft: mutated.result,
      planImpact: impact,
      revision: mutated.state.revision,
    },
    human: [
      `Draft ${mutated.result.id} saved by ${author.id}. It is not part of the plan yet.`,
      `Accepting it changes the plan to ${impact.planVersion} and invalidates ${impact.changedSections.join(', ') || 'no sections'}.`,
      'A human accepts it with: ac decision accept <feature> --draft <id> --by <human> --confirm-human',
    ].join('\n'),
  }
}

async function runDecisionAccept({
  props,
  featureId,
}: {
  props: CommandContext
  featureId: string
}): Promise<CommandResult> {
  const draftId = requireFlag({
    args: props.args,
    name: 'draft',
    hint: 'Provide the draft id.',
  })
  const approver = resolveApprover({
    args: props.args,
    action: 'Accepting a decision draft',
  })
  const acceptedBy = approver.by
  const note = getStringFlag({ args: props.args, name: 'note' })
  const result = await withApprovalAuthority({
    root: props.root,
    featureId,
    approver,
    kind: 'decisions',
    target: draftId,
    run: () =>
      acceptDecisionDraft({
        root: props.root,
        featureId,
        draftId,
        acceptedBy,
        actor: approver.actor,
        // Accepting approves the decision too, unless --no-approve.
        approve: !getBooleanFlag({ args: props.args, name: 'no-approve' }),
        ...(note ? { note } : {}),
      }),
  })
  return {
    data: result,
    human: [
      `Accepted ${result.draftId} into the plan at ${result.planVersion}.`,
      result.changedSections.length
        ? `Changed: ${result.changedSections.join(', ')}. Sections they cover need a new sign-off.`
        : 'No approved sections changed.',
      result.approved
        ? `Decision ${result.draftId} approved by ${acceptedBy}.`
        : `Approve it with: ac decision approve ${featureId} --decision ${result.draftId} --by ${acceptedBy} --confirm-human`,
    ].join('\n'),
  }
}

async function runDecisionApprove({
  props,
  featureId,
  bundle,
}: {
  props: CommandContext
  featureId: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
}): Promise<CommandResult> {
  const decisionId = requireFlag({
    args: props.args,
    name: 'decision',
    hint: 'Provide the decision id.',
  })
  const approver = resolveApprover({ args: props.args, action: 'Decision approval' })
  const approvedBy = approver.by
  const note = getStringFlag({ args: props.args, name: 'note' })
  const mutated = await withApprovalAuthority({
    root: props.root,
    featureId,
    approver,
    kind: 'decisions',
    target: decisionId,
    run: () =>
      mutateFeatureState({
        activityRoot: props.root,
        featureId,
        stateFile: bundle.stateFile,
        mutate: (state) => {
          const result = approveDecision({
            feature: bundle.feature,
            state,
            decisionId,
            approvedBy,
            actor: approver.actor,
            ...(note ? { note } : {}),
          })
          return { state: result.state, result: result.approval }
        },
      }),
  })
  return {
    data: {
      featureId,
      decisionId,
      approval: mutated.result,
      revision: mutated.state.revision,
    },
    human: `Approved decision ${decisionId} by ${approvedBy}. State revision ${mutated.state.revision}.`,
  }
}
