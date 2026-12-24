import {
  postConversationInboxAction,
  type ConversationInboxAction,
} from '../../../../../../modules/conversations/lib/conversationInboxAction/conversationInboxAction'
import { apiPost } from '../../../../../../utils/api/api/api'
import { type ListedAgent, type ListedFeature } from '../../../../agentCenterTypes'
import { type SettleTarget, settleKey } from '../../../../SettleToast/SettleToast'
import type { useAgentSidebarSelection } from '../../useAgentSidebarSelection/useAgentSidebarSelection'

type Selection = ReturnType<typeof useAgentSidebarSelection>

/** Inbox actions (read, pin, settle) on feature agents and conversations, and renaming. */
export function sidebarInboxActions(props: { previous: Selection }) {
  const { setActionError, load, setSettleToast, runOptimisticSettle } = props.previous
  const inboxAction = async (
    feature: ListedFeature,
    agent: Pick<ListedAgent, 'id'>,
    action: 'read' | 'unread' | 'pin' | 'unpin' | 'archive' | 'unarchive',
  ): Promise<{ ok: boolean }> => {
    setActionError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(feature.id)}/chat-agents/${encodeURIComponent(agent.id)}/inbox`,
        body: { action },
      })
      await load()
      return { ok: true }
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
      return { ok: false }
    }
  }
  const conversationInbox = async (
    conversationId: string,
    action: ConversationInboxAction,
  ): Promise<{ ok: boolean }> => {
    setActionError(null)
    try {
      await postConversationInboxAction({ conversationId, action })
      await load()
      return { ok: true }
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
      return { ok: false }
    }
  }
  const renameConversation = async (
    conversationId: string,
    title: string,
  ): Promise<void> => {
    await apiPost({
      path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/title`,
      body: { title },
    })
    await load()
  }
  const toggleSettled = async (settle: {
    target: SettleTarget
    settled: boolean
    onSettled?: () => void
  }): Promise<{ ok: boolean }> => {
    const key = settleKey({ target: settle.target })
    const clearToast = () =>
      setSettleToast((toast) =>
        toast && settleKey({ target: toast.target }) === key ? null : toast,
      )
    return runOptimisticSettle({
      key,
      settled: settle.settled,
      onStart: () => {
        if (settle.settled) clearToast()
        else {
          setSettleToast({ target: settle.target, reopen: Boolean(settle.onSettled) })
          settle.onSettled?.()
        }
      },
      onFailure: () => {
        if (!settle.settled) clearToast()
      },
      request: () => {
        const action = settle.settled ? 'unarchive' : 'archive'
        return settle.target.kind === 'conversation'
          ? conversationInbox(settle.target.conversationId, action)
          : inboxAction(settle.target.feature, { id: settle.target.agentId }, action)
      },
    })
  }
  return { inboxAction, conversationInbox, renameConversation, toggleSettled }
}
