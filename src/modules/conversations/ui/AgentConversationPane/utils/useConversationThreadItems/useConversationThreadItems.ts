import type { usePaneConversation } from '../usePaneConversation/usePaneConversation'
import { useCallback, useMemo } from 'react'
import { type ConversationItem } from '../../../../lib/useConversation/useConversation'
import { useOptimisticMessages } from '../../../../lib/useOptimisticMessages/useOptimisticMessages'
import { conversationMessageItems } from '../../../../lib/conversationMessageItems/conversationMessageItems'
import {
  agentPlanFromItems,
  groupConversationItems,
} from '../../../ConversationThread/ConversationThread'
import { apiUrl } from '../../../../../../utils/api/api/api'

/** The thread's message groups, the plan, optimistic messages, and attachment previews. */
export function useConversationThreadItems(props: {
  pane: ReturnType<typeof usePaneConversation>
  hiddenIds: string[]
}) {
  const { conversation, isProjectSetup, conversationPath } = props.pane
  const { hiddenIds } = props
  const activities = props.pane.inspection.data?.activities
  const optimistic = useOptimisticMessages({
    recorded: (conversation?.messages ?? [])
      .filter((message) => message.role === 'user')
      .map((message) => ({
        text: message.text,
        attachments: (message.attachments ?? []).map((file) => file.name),
      })),
    storeKey: `${props.pane.scope ?? 'project'}:${props.pane.conversationId}`,
  })
  const inFlight = optimistic.messages.find((message) => !message.failed)
  const plan = useMemo(
    () => agentPlanFromItems({ items: activities ?? [] }).plan,
    [activities],
  )
  const groups = useMemo(
    () =>
      groupConversationItems([
        ...conversationMessageItems({
          messages: conversation?.messages ?? [],
          isProjectSetup,
        }).items.filter((item) => !hiddenIds.includes(item.id)),
        ...(activities ?? []),
      ]),
    [conversation?.messages, activities, isProjectSetup, hiddenIds],
  )
  const attachmentsFor = useCallback(
    (item: ConversationItem) => {
      const message = (conversation?.messages ?? []).find(
        (candidate) => candidate.id === item.id,
      )
      return (message?.attachments ?? []).map((file) => ({
        id: file.id,
        name: file.name,
        src: apiUrl(
          conversationPath(`/attachments/${encodeURIComponent(file.id)}?preview=1`),
        ),
      }))
    },
    [conversation?.messages, props.pane.conversationId],
  )
  return { optimistic, inFlight, plan, groups, attachmentsFor }
}
