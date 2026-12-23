import { apiPost } from '../../../../../utils/api/api/api'
import { desktopBridge } from '../../../../../utils/host/host/host'

export type ApprovalDecision = 'accept' | 'acceptForSession' | 'decline'

type AgentRequestAnswer =
  | { kind: 'approval'; conversationId: string; id: string; decision: ApprovalDecision }
  | { kind: 'question'; conversationId: string; id: string; answer: unknown }

/**
 * Answers a provider approval or native question of a conversation. Inside
 * the desktop app the answer goes through the host's trusted channel, which
 * adds the host token only for a request from the focused app page: the
 * local API accepts answers for a conversation running a handoff from that
 * channel alone, so no agent that reaches the API answers for the person.
 * Outside the desktop app the answer is posted directly.
 */
export async function answerAgentRequest(props: AgentRequestAnswer): Promise<void> {
  const desktop = desktopBridge()?.controlInitiative
  if (desktop) {
    const result = (await desktop(
      props.kind === 'approval'
        ? {
            action: 'approve',
            conversationId: props.conversationId,
            approvalId: props.id,
            decision: props.decision,
          }
        : {
            action: 'answer',
            conversationId: props.conversationId,
            questionId: props.id,
            answer: props.answer,
          },
    )) as { cancelled?: boolean } | undefined
    if (result?.cancelled) throw new Error('The answer was not sent.')
    return
  }
  const conversation = encodeURIComponent(props.conversationId)
  const id = encodeURIComponent(props.id)
  await apiPost(
    props.kind === 'approval'
      ? {
          path: `/api/agent-conversations/${conversation}/approvals/${id}`,
          body: { decision: props.decision },
        }
      : {
          path: `/api/agent-conversations/${conversation}/questions/${id}`,
          body: props.answer,
        },
  )
}
