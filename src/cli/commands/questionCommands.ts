import { assertFeatureWritable } from '../../core/features/assertFeatureWritable/assertFeatureWritable'
import { withApprovalAuthority } from '../../core/approvals/approvalAuthority/approvalAuthority'
import {
  addOpenQuestion,
  answerOpenQuestion,
  proposeQuestionAnswer,
  removeOpenQuestion,
} from '../../core/decisions/openQuestions/openQuestions'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../core/repositories/stateRepository/stateRepository'
import {
  readJsonInput,
  requireFeatureId,
  requireFlag,
  resolveApprover,
  resolveAuthor,
} from './common'
import type { CommandContext, CommandResult } from './types'

export async function runQuestionCommand(props: CommandContext): Promise<CommandResult> {
  const action = props.args.positionals[1]
  const featureId = requireFeatureId({ args: props.args })
  const bundle = await loadFeatureBundle({ root: props.root, featureId })
  assertFeatureWritable({ state: bundle.state, featureId: bundle.feature.id })

  if (action === 'list') return runQuestionList({ featureId, bundle })

  if (action === 'open') {
    const raw = await readJsonInput({ args: props.args })
    const parsed = raw as { question?: string; blocking?: boolean }
    if (typeof parsed?.question !== 'string' || !parsed.question.trim()) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Question input needs a question string.',
      })
    }
    const author = resolveAuthor({ args: props.args })
    const result = await addOpenQuestion({
      root: props.root,
      featureId,
      question: parsed.question,
      blocking: parsed.blocking === true,
      author,
    })
    return {
      data: { featureId, ...result },
      human: `Added question to ${featureId} at plan ${result.planVersion}.`,
    }
  }

  if (action === 'propose-answer')
    return runQuestionProposeAnswer({ props, featureId, bundle })

  if (action === 'answer') {
    const questionId = requireFlag({
      args: props.args,
      name: 'id',
      hint: 'Provide the question id.',
    })
    const approver = resolveApprover({
      args: props.args,
      action: 'Answering an open question',
    })
    const answer = requireFlag({
      args: props.args,
      name: 'answer',
      hint: 'Provide the answer text.',
    })
    const result = await withApprovalAuthority({
      root: props.root,
      featureId,
      approver,
      kind: 'questions',
      target: questionId,
      run: () =>
        answerOpenQuestion({
          root: props.root,
          featureId,
          questionId,
          answer,
          resolvedBy: approver.by,
        }),
    })
    return {
      data: { featureId, questionId, planVersion: result.planVersion },
      human: `Resolved ${questionId} at plan ${result.planVersion}. Re-approval may be required.`,
    }
  }

  if (action === 'remove') {
    const questionId = requireFlag({
      args: props.args,
      name: 'id',
      hint: 'Provide the question id.',
    })
    const approver = resolveApprover({
      args: props.args,
      action: 'Removing an open question',
    })
    const result = await withApprovalAuthority({
      root: props.root,
      featureId,
      approver,
      kind: 'questions',
      target: questionId,
      run: () =>
        removeOpenQuestion({
          root: props.root,
          featureId,
          questionId,
          removedBy: approver.by,
        }),
    })
    return {
      data: { featureId, questionId, planVersion: result.planVersion },
      human: `Removed ${questionId} at plan ${result.planVersion}. Re-approval may be required.`,
    }
  }

  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `Unknown question command: ${action ?? '(missing)'}. Try: list, open, propose-answer, answer, remove.`,
  })
}

async function runQuestionList({
  featureId,
  bundle,
}: {
  featureId: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
}): Promise<CommandResult> {
  const proposals = bundle.state.questions.proposals
  return {
    data: {
      featureId,
      planVersion: bundle.planVersion,
      questions: bundle.feature.discovery.openQuestions,
      proposals,
    },
    human: [
      `Open questions for ${featureId}`,
      '',
      ...bundle.feature.discovery.openQuestions.map((question) => {
        const proposal = proposals.find(
          (candidate) => candidate.questionId === question.id,
        )
        return [
          `${question.id}  ${question.status.toUpperCase()}${question.blocking ? ' [blocking]' : ''}  ${question.question}`,
          question.answer
            ? `  Answer: ${question.answer} (by ${question.resolvedBy ?? 'human'})`
            : '  No answer yet',
          proposal ? `  Proposed by ${proposal.author.id}: ${proposal.answer}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      }),
    ].join('\n'),
  }
}

async function runQuestionProposeAnswer({
  props,
  featureId,
  bundle,
}: {
  props: CommandContext
  featureId: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
}): Promise<CommandResult> {
  const questionId = requireFlag({
    args: props.args,
    name: 'id',
    hint: 'Provide the question id.',
  })
  const raw = await readJsonInput({ args: props.args })
  const parsed = raw as { answer?: string; evidence?: string[] }
  const answer = parsed?.answer
  if (typeof answer !== 'string' || !answer.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Question answer input needs an answer string.',
    })
  }
  const author = resolveAuthor({ args: props.args })
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId,
    stateFile: bundle.stateFile,
    mutate: (state) => {
      const result = proposeQuestionAnswer({
        feature: bundle.feature,
        state,
        questionId,
        answer,
        evidence: parsed.evidence ?? [],
        author,
        planVersion: bundle.planVersion,
      })
      return { state: result.state, result: result.proposal }
    },
  })
  return {
    data: { featureId, proposal: mutated.result, revision: mutated.state.revision },
    human: `Recorded a proposed answer for ${questionId}. A human still has to resolve it.`,
  }
}
