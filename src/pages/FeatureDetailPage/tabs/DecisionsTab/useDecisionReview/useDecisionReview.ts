import { useCallback, useEffect, useState } from 'react'
import { apiPost } from '../../../../../utils/api/api/api'
import { useReviewerIdentity } from '../../../../../utils/features/useReviewerIdentity/useReviewerIdentity'
import type { DecisionsTabProps } from '../DecisionsTab'

export type DecisionDraftFormValues = {
  title: string
  context: string
  decision: string
  rationale: string
  tradeoffs: string
  affectedRequirementIds: string
  affectedTaskIds: string
  supersedes: string
}

export type DecisionReview = ReturnType<typeof useDecisionReview>

const emptyDraftForm: DecisionDraftFormValues = {
  title: '',
  context: '',
  decision: '',
  rationale: '',
  tradeoffs: '',
  affectedRequirementIds: '',
  affectedTaskIds: '',
  supersedes: '',
}

const listOf = (text: string, separator: string): string[] =>
  text
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean)

function draftRequestBody(props: { form: DecisionDraftFormValues; authoredBy: string }) {
  const { form } = props
  return {
    title: form.title,
    context: form.context,
    decision: form.decision,
    rationale: form.rationale,
    tradeoffs: listOf(form.tradeoffs, '\n'),
    affectedRequirementIds: listOf(form.affectedRequirementIds, ','),
    affectedTaskIds: listOf(form.affectedTaskIds, ','),
    ...(form.supersedes.trim() ? { supersedes: form.supersedes.trim() } : {}),
    authoredBy: props.authoredBy,
  }
}

export function useDecisionReview(props: DecisionsTabProps) {
  const { detail, onNext, onRefresh } = props
  const { reviewer: defaultReviewer } = useReviewerIdentity()
  const [reviewer, setReviewer] = useState('')
  const effectiveReviewer = reviewer || defaultReviewer
  const [note, setNote] = useState('')
  const [busyDecision, setBusyDecision] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const featureId = props.detail.feature.id
  const questionReview = useQuestionReview({ featureId, effectiveReviewer, onRefresh })
  const drafts = useDecisionDrafts({ featureId, effectiveReviewer, note, onRefresh })

  const approve = async (decisionId: string): Promise<void> => {
    setBusyDecision(decisionId)
    setError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(featureId)}/decisions/${decisionId}/approve`,
        body: {
          confirmHuman: true,
          approvedBy: effectiveReviewer,
          note: note || undefined,
        },
      })
      onRefresh()
      if (
        detail.decisions.filter((decision) => decision.effectiveStatus === 'proposed')
          .length === 1 &&
        detail.feature.discovery.openQuestions.every(
          (question) => question.status !== 'open',
        )
      )
        onNext()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyDecision(null)
    }
  }

  const questions = props.detail.feature.discovery.openQuestions
  const unresolvedQuestions = questions.filter((question) => question.status === 'open')
  const openDrafts = props.detail.decisionDrafts.filter(
    (draft) => draft.status === 'draft',
  )

  const approveAll = useCallback(async (): Promise<void> => {
    if (!effectiveReviewer.trim()) {
      setError('A human reviewer is required to approve decisions.')
      return
    }
    if (unresolvedQuestions.length > 0) {
      setError('Answer or remove all open questions before approving decisions.')
      return
    }
    const pending = detail.decisions.filter(
      (decision) => decision.effectiveStatus === 'proposed',
    )
    if (pending.length === 0) return
    setBusyDecision('all')
    setError(null)
    try {
      for (const decision of pending) {
        await apiPost({
          path: `/api/features/${encodeURIComponent(detail.feature.id)}/decisions/${decision.decision.id}/approve`,
          body: {
            confirmHuman: true,
            approvedBy: effectiveReviewer,
            note: note || undefined,
          },
        })
      }
      onRefresh()
      onNext()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyDecision(null)
    }
  }, [
    detail.decisions,
    detail.feature.id,
    effectiveReviewer,
    note,
    onNext,
    onRefresh,
    unresolvedQuestions.length,
  ])

  useEffect(() => {
    const handler = (): void => {
      void approveAll()
    }
    window.addEventListener('ac:approve-all-decisions', handler)
    return () => window.removeEventListener('ac:approve-all-decisions', handler)
  }, [approveAll])
  return {
    ...questionReview,
    ...drafts,
    unresolvedQuestions,
    questions,
    featureId,
    effectiveReviewer,
    openDrafts,
    detail,
    setReviewer,
    note,
    setNote,
    error,
    busyDecision,
    approve,
  }
}

/** Answering and removing the plan's open questions. */
function useQuestionReview(props: {
  featureId: string
  effectiveReviewer: string
  onRefresh: () => void
}) {
  const { featureId, effectiveReviewer, onRefresh } = props
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [busyQuestion, setBusyQuestion] = useState<string | null>(null)
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [removeQuestionId, setRemoveQuestionId] = useState<string | null>(null)

  const answerQuestion = async (questionId: string): Promise<void> => {
    setBusyQuestion(questionId)
    setQuestionError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(featureId)}/questions/${questionId}/answer`,
        body: {
          confirmHuman: true,
          answer: answers[questionId] ?? '',
          resolvedBy: effectiveReviewer,
        },
      })
      onRefresh()
    } catch (cause) {
      setQuestionError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyQuestion(null)
    }
  }

  const removeQuestion = async (): Promise<void> => {
    if (!removeQuestionId) return
    setBusyQuestion(removeQuestionId)
    setQuestionError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(featureId)}/questions/${removeQuestionId}/remove`,
        body: { confirmHuman: true },
      })
      setRemoveQuestionId(null)
      onRefresh()
    } catch (cause) {
      setQuestionError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyQuestion(null)
    }
  }
  return {
    answers,
    setAnswers,
    busyQuestion,
    questionError,
    removeQuestionId,
    setRemoveQuestionId,
    answerQuestion,
    removeQuestion,
  }
}

/** Decision drafts: asking the agent for one, proposing one, and accepting or rejecting it. */
function useDecisionDrafts(props: {
  featureId: string
  effectiveReviewer: string
  note: string
  onRefresh: () => void
}) {
  const { featureId, effectiveReviewer, note, onRefresh } = props
  const [draftOpen, setDraftOpen] = useState(false)
  const [draftBusy, setDraftBusy] = useState<string | null>(null)
  const [draftError, setDraftError] = useState<string | null>(null)
  const [agentNotice, setAgentNotice] = useState<string | null>(null)
  const [draftForm, setDraftForm] = useState<DecisionDraftFormValues>(emptyDraftForm)

  const askAgent = async (message: string): Promise<void> => {
    setDraftError(null)
    setAgentNotice(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(featureId)}/agent/messages`,
        body: { message },
      })
      setAgentNotice(
        'Sent to the feature agent. Its proposal appears here as a draft for review.',
      )
    } catch (cause) {
      setDraftError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const proposeDraft = async (): Promise<void> => {
    setDraftBusy('create')
    setDraftError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(featureId)}/decision-drafts`,
        body: draftRequestBody({ form: draftForm, authoredBy: effectiveReviewer }),
      })
      setDraftOpen(false)
      setDraftForm(emptyDraftForm)
      onRefresh()
    } catch (cause) {
      setDraftError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setDraftBusy(null)
    }
  }

  const decideDraft = async (
    draftId: string,
    action: 'accept' | 'reject',
    approveDecision?: boolean,
  ): Promise<void> => {
    if (!effectiveReviewer.trim()) {
      setDraftError('A human reviewer is required to accept or reject a draft.')
      return
    }
    setDraftBusy(`${action}:${draftId}`)
    setDraftError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(featureId)}/decision-drafts/${draftId}/${action}`,
        body:
          action === 'accept'
            ? {
                confirmHuman: true,
                acceptedBy: effectiveReviewer,
                ...(approveDecision ? { approve: true } : {}),
                ...(note ? { note } : {}),
              }
            : {
                confirmHuman: true,
                reviewedBy: effectiveReviewer,
                ...(note ? { note } : {}),
              },
      })
      onRefresh()
    } catch (cause) {
      setDraftError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setDraftBusy(null)
    }
  }
  return {
    draftOpen,
    setDraftOpen,
    draftBusy,
    draftError,
    agentNotice,
    draftForm,
    setDraftForm,
    askAgent,
    proposeDraft,
    decideDraft,
  }
}
