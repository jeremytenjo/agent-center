import { useEffect, useRef, useState } from 'react'
import { useHandoffRunExecution } from '../../../../lib/useHandoffs/useHandoffs'
import { answerAgentRequest } from '../../../../../conversations/lib/agentRequests/answerAgentRequest/answerAgentRequest'

/** Live question and approval answers, and keeping the output pinned to its latest line. */
export function useLiveOutputInteractions(props: {
  exec: ReturnType<typeof useHandoffRunExecution>
  runId?: string
}) {
  const { exec } = props
  const [questionBusy, setQuestionBusy] = useState(false)
  const [approvalBusy, setApprovalBusy] = useState<
    'accept' | 'acceptForSession' | 'decline' | null
  >(null)
  const [interactionError, setInteractionError] = useState<string | null>(null)
  const [pinnedBottom, setPinnedBottom] = useState(true)
  const outputRef = useRef<HTMLDivElement>(null)

  const execution = exec.data?.runId === props.runId ? exec.data : null

  useEffect(() => {
    if (!execution?.live || !pinnedBottom) return
    const el = outputRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [
    execution?.activities.length,
    execution?.turns.length,
    execution?.progress,
    execution?.live,
    pinnedBottom,
  ])

  const handleScroll = () => {
    const el = outputRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48
    setPinnedBottom(nearBottom)
  }

  const handleAnswerQuestion = (payload: unknown) => {
    if (!execution?.live || !execution.question || questionBusy) return
    setQuestionBusy(true)
    setInteractionError(null)
    void answerAgentRequest({
      kind: 'question',
      conversationId: execution.destinationConversationId,
      id: execution.question.id,
      answer: payload,
    })
      .then(() => {
        void exec.refresh()
      })
      .catch((error) => {
        setInteractionError(
          error instanceof Error ? error.message : 'Could not send answer.',
        )
      })
      .finally(() => {
        setQuestionBusy(false)
      })
  }

  const handleRespondApproval = (decision: 'accept' | 'acceptForSession' | 'decline') => {
    if (!execution?.live || !execution.approval || approvalBusy) return
    setApprovalBusy(decision)
    setInteractionError(null)
    void answerAgentRequest({
      kind: 'approval',
      conversationId: execution.destinationConversationId,
      id: execution.approval.id,
      decision,
    })
      .then(() => {
        void exec.refresh()
      })
      .catch((error) => {
        setInteractionError(
          error instanceof Error ? error.message : 'Could not send decision.',
        )
      })
      .finally(() => {
        setApprovalBusy(null)
      })
  }
  const jumpToLatest = () => {
    setPinnedBottom(true)
    const el = outputRef.current
    if (el) el.scrollTop = el.scrollHeight
  }
  return {
    execution,
    questionBusy,
    approvalBusy,
    interactionError,
    pinnedBottom,
    outputRef,
    handleScroll,
    handleAnswerQuestion,
    handleRespondApproval,
    jumpToLatest,
  }
}
