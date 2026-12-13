import { useState } from 'react'

import {
  answerAgentRequest,
  type ApprovalDecision,
} from '../../../../lib/agentRequests/answerAgentRequest/answerAgentRequest'

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Sends the person's answer to a conversation's pending question or approval. */
export function useAgentRequestAnswers(props: {
  conversationId: string
  questionId: string | undefined
  approvalId: string | undefined
  refresh: () => Promise<unknown>
}): {
  question: { busy: boolean; error: string | null; answer: (answer: unknown) => void }
  approval: {
    busy: ApprovalDecision | null
    error: string | null
    respond: (decision: ApprovalDecision) => void
  }
} {
  const [questionBusy, setQuestionBusy] = useState(false)
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [approvalBusy, setApprovalBusy] = useState<ApprovalDecision | null>(null)
  const [approvalError, setApprovalError] = useState<string | null>(null)

  const answer = async (value: unknown): Promise<void> => {
    if (!props.questionId || questionBusy) return
    setQuestionBusy(true)
    setQuestionError(null)
    try {
      await answerAgentRequest({
        kind: 'question',
        conversationId: props.conversationId,
        id: props.questionId,
        answer: value,
      })
      await props.refresh()
    } catch (error) {
      setQuestionError(messageOf(error))
    } finally {
      setQuestionBusy(false)
    }
  }
  const respond = async (decision: ApprovalDecision): Promise<void> => {
    if (!props.approvalId || approvalBusy) return
    setApprovalBusy(decision)
    setApprovalError(null)
    try {
      await answerAgentRequest({
        kind: 'approval',
        conversationId: props.conversationId,
        id: props.approvalId,
        decision,
      })
      await props.refresh()
    } catch (error) {
      setApprovalError(messageOf(error))
    } finally {
      setApprovalBusy(null)
    }
  }
  return {
    question: {
      busy: questionBusy,
      error: questionError,
      answer: (value) => void answer(value),
    },
    approval: {
      busy: approvalBusy,
      error: approvalError,
      respond: (decision) => void respond(decision),
    },
  }
}
