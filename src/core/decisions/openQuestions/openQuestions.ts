import type { Author, QuestionProposal } from '../../../schemas/decisionDraft.schema'
import type { OpenQuestion } from '../../../schemas/discovery.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { FeatureManagerError, ERROR_CODES } from '../../errors/FeatureManagerError'
import {
  applyFeatureEdit,
  restoreFeatureSource,
} from '../../features/applyFeatureEdit/applyFeatureEdit'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { validatePlan } from '../../validation/validatePlan/validatePlan'

function requireOpenQuestion(props: {
  feature: FeatureDefinition
  questionId: string
}): OpenQuestion {
  const question = props.feature.discovery.openQuestions.find(
    (candidate) => candidate.id === props.questionId,
  )
  if (!question) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: `Question ${props.questionId} does not exist in feature ${props.feature.id}.`,
    })
  }
  if (question.status !== 'open') {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidTransition,
      message: `Question ${props.questionId} is already resolved.`,
    })
  }
  return question
}

/**
 * Records an agent's suggested answer. A proposal is not an answer: the human
 * still resolves the question, and the plan stays unchanged until then.
 */
export function proposeQuestionAnswer(props: {
  feature: FeatureDefinition
  state: FeatureState
  questionId: string
  answer: string
  evidence: string[]
  author: Author
  planVersion: string
  now?: string
}): { state: FeatureState; proposal: QuestionProposal } {
  requireOpenQuestion({ feature: props.feature, questionId: props.questionId })
  const proposal: QuestionProposal = {
    questionId: props.questionId,
    answer: props.answer,
    evidence: props.evidence,
    author: props.author,
    basedOnPlanVersion: props.planVersion,
    createdAt: props.now ?? new Date().toISOString(),
  }
  return {
    state: {
      ...props.state,
      questions: {
        ...props.state.questions,
        proposals: [
          ...props.state.questions.proposals.filter(
            (candidate) => candidate.questionId !== props.questionId,
          ),
          proposal,
        ],
      },
    },
    proposal,
  }
}

function nextQuestions(props: {
  feature: FeatureDefinition
  questionId: string
  answer: string
  resolvedBy: string
  now: string
}): OpenQuestion[] {
  return props.feature.discovery.openQuestions.map((question) => {
    if (question.id !== props.questionId) return question
    return {
      ...question,
      status: 'resolved' as const,
      answer: props.answer.trim(),
      resolvedBy: props.resolvedBy.trim(),
      resolvedAt: props.now,
    }
  })
}

/**
 * Writes a human answer into the authored plan, validates the result, and
 * restores the previous source when the plan would become invalid.
 */
export async function answerOpenQuestion(props: {
  root: string
  featureId: string
  questionId: string
  answer: string
  resolvedBy: string
  now?: string
}): Promise<{ questions: OpenQuestion[]; planVersion: string; path: string }> {
  const answer = props.answer.trim()
  const resolvedBy = props.resolvedBy.trim()
  if (!answer) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'An answer is required.',
    })
  }
  if (!resolvedBy) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'A resolver name is required.',
    })
  }
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  requireOpenQuestion({ feature: bundle.feature, questionId: props.questionId })
  const questions = nextQuestions({
    feature: bundle.feature,
    questionId: props.questionId,
    answer,
    resolvedBy,
    now: props.now ?? new Date().toISOString(),
  })
  const written = await applyFeatureEdit({
    featureDirectory: bundle.featureDirectory,
    property: 'openQuestions',
    value: questions,
  })
  let reloaded: Awaited<ReturnType<typeof loadFeatureBundle>>
  try {
    reloaded = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
    const validation = validatePlan({
      feature: reloaded.feature,
      state: reloaded.state,
      planVersion: reloaded.planVersion,
    })
    const structural = validation.findings.filter(
      (finding) => finding.severity === 'error' && finding.source !== 'approval',
    )
    if (structural.length > 0) {
      throw new FeatureManagerError({
        code: ERROR_CODES.validationFailed,
        message: `The answer was not saved because the plan would be invalid: ${structural
          .map((finding) => finding.message)
          .join('; ')}`,
        details: { findings: structural },
      })
    }
  } catch (error) {
    await restoreFeatureSource({ path: written.path, source: written.previousSource })
    throw error
  }
  await mutateFeatureState({
    featureId: props.featureId,
    stateFile: reloaded.stateFile,
    mutate: (state) => ({
      state: {
        ...state,
        questions: {
          ...state.questions,
          proposals: state.questions.proposals.filter(
            (proposal) => proposal.questionId !== props.questionId,
          ),
        },
      },
      result: undefined,
    }),
  })
  return {
    questions: reloaded.feature.discovery.openQuestions,
    planVersion: reloaded.planVersion,
    path: written.path,
  }
}

export async function removeOpenQuestion(props: {
  root: string
  featureId: string
  questionId: string
  removedBy: string
  now?: string
}): Promise<{ questions: OpenQuestion[]; planVersion: string; path: string }> {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const existing = bundle.feature.discovery.openQuestions.find(
    (question) => question.id === props.questionId,
  )
  if (!existing) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: `Question ${props.questionId} does not exist.`,
    })
  }
  const questions = bundle.feature.discovery.openQuestions.filter(
    (question) => question.id !== props.questionId,
  )
  const written = await applyFeatureEdit({
    featureDirectory: bundle.featureDirectory,
    property: 'openQuestions',
    value: questions,
  })
  let reloaded: Awaited<ReturnType<typeof loadFeatureBundle>>
  try {
    reloaded = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
    const validation = validatePlan({
      feature: reloaded.feature,
      state: reloaded.state,
      planVersion: reloaded.planVersion,
    })
    const structural = validation.findings.filter(
      (finding) => finding.severity === 'error' && finding.source !== 'approval',
    )
    if (structural.length > 0) {
      throw new FeatureManagerError({
        code: ERROR_CODES.validationFailed,
        message: `Question ${props.questionId} was not removed because the plan would be invalid: ${structural
          .map((finding) => finding.message)
          .join('; ')}`,
        details: { findings: structural },
      })
    }
  } catch (error) {
    await restoreFeatureSource({ path: written.path, source: written.previousSource })
    throw error
  }
  await mutateFeatureState({
    featureId: props.featureId,
    stateFile: reloaded.stateFile,
    mutate: (state) => ({
      state: {
        ...state,
        questions: {
          ...state.questions,
          proposals: state.questions.proposals.filter(
            (proposal) => proposal.questionId !== props.questionId,
          ),
        },
      },
      result: undefined,
    }),
  })
  return {
    questions: reloaded.feature.discovery.openQuestions,
    planVersion: reloaded.planVersion,
    path: written.path,
  }
}

/**
 * Adds a question to the authored plan. Agents may open questions; only a human
 * resolves them, and the plan change is validated and rolled back on failure.
 */
export async function addOpenQuestion(props: {
  root: string
  featureId: string
  question: string
  blocking: boolean
  author: Author
  now?: string
}): Promise<{ questions: OpenQuestion[]; planVersion: string; path: string }> {
  const question = props.question.trim()
  if (!question) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'A question is required.',
    })
  }
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const nextNumber =
    Math.max(
      0,
      ...bundle.feature.discovery.openQuestions.map((item) => Number(item.id.slice(2))),
    ) + 1
  const next: OpenQuestion[] = [
    ...bundle.feature.discovery.openQuestions,
    {
      id: `Q-${String(nextNumber).padStart(2, '0')}`,
      question,
      status: 'open',
      blocking: props.blocking,
    },
  ]
  const written = await applyFeatureEdit({
    featureDirectory: bundle.featureDirectory,
    property: 'openQuestions',
    value: next,
  })
  // An unresolved question is a legitimate plan state, so only verify that the
  // edited source still loads. The plan is unapproved until a human approves it.
  let reloaded: Awaited<ReturnType<typeof loadFeatureBundle>>
  try {
    reloaded = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  } catch (error) {
    await restoreFeatureSource({ path: written.path, source: written.previousSource })
    throw error
  }
  return {
    questions: reloaded.feature.discovery.openQuestions,
    planVersion: reloaded.planVersion,
    path: written.path,
  }
}
