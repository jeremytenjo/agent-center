import { useEffect, useMemo } from 'react'
import useSWR from 'swr'

import { conversationItemText } from '../../../../components/ConversationMessage/ConversationMessage'
import { groupConversationItems } from '../../../../components/ConversationThread/ConversationThread'
import type { Conversation } from '../../../../hooks/useConversation'
import { featureConversationItems } from '../../../../lib/featureConversationItems/featureConversationItems'
import { apiGet, apiPost } from '../../../../utils/api'
import { PhoneChat } from '../PhoneChat/PhoneChat'
import { phoneHref } from '../phoneRoute/phoneRoute'
import { usePhoneEvents } from '../utils/phoneSwr/phoneSwr'

/** A feature agent's chat on the phone: read, send, stop, and answer it. */
export function PhoneFeatureAgent(props: {
  projectId: string
  featureId: string
  agentId: string
}) {
  const basePath = `/api/features/${encodeURIComponent(props.featureId)}/chat-agents/${encodeURIComponent(props.agentId)}`
  const { connected } = usePhoneEvents({ scope: props.projectId })
  const conversation = useSWR(
    [props.projectId, `${basePath}/conversation`],
    ([, path]) => apiGet<Conversation>({ path }),
    {
      refreshInterval: (data) => (data?.busy ? 1500 : connected ? 0 : 5000),
      refreshWhenHidden: false,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )
  const items = useMemo(
    () =>
      featureConversationItems({ turns: conversation.data?.history?.turns ?? [] }).items,
    [conversation.data?.history],
  )
  const groups = useMemo(() => groupConversationItems(items), [items])

  // Opening the chat marks the agent read, as selecting it on the Mac does.
  useEffect(() => {
    void apiPost({ path: `${basePath}/inbox`, body: { action: 'read' } }).catch(
      () => undefined,
    )
  }, [basePath, conversation.data?.busy])

  const data = conversation.data
  return (
    <PhoneChat
      title={data?.agent?.name ?? 'Feature agent'}
      subtitle='Feature agent'
      backHref={phoneHref({
        name: 'feature',
        projectId: props.projectId,
        featureId: props.featureId,
      })}
      basePath={basePath}
      loaded={Boolean(data)}
      error={conversation.error}
      refresh={() => conversation.mutate()}
      groups={groups}
      recordedUserTexts={items
        .filter((item) => item.type === 'userMessage')
        .map((item) => conversationItemText(item))}
      busy={Boolean(data?.busy)}
      workingSince={null}
      progress={data?.progress ?? ''}
      plan={null}
      question={data?.question ?? null}
      approval={data?.approval ?? null}
      runtimeError={data?.runtimeError ?? data?.historyError ?? null}
    />
  )
}
