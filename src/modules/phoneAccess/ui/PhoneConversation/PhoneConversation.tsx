import { useEffect, useMemo, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { Check, Loader2Icon, Undo2 } from 'lucide-react'

import { Button } from '../../../../components/ui/button'

import {
  agentPlanFromItems,
  groupConversationItems,
} from '../../../../components/ConversationThread/ConversationThread'
import type {
  ConversationApproval,
  ConversationItem,
  ConversationQuestion,
} from '../../../../hooks/useConversation'
import { conversationMessageItems } from '../../../../lib/conversationMessageItems/conversationMessageItems'
import type { AgentConversation } from '../../../../schemas/agentType.schema'
import { apiGet, apiPost, apiUrl } from '../../../../utils/api'
import { PinStateIcon } from '../../../../components/ui/PinStateIcon'
import { PhoneChat } from '../PhoneChat/PhoneChat'
import { phoneHref } from '../phoneRoute/phoneRoute'
import { usePhoneEvents } from '../utils/phoneSwr/phoneSwr'

type Inspection = {
  conversation: AgentConversation
  busy: boolean
  progress: string
  runtimeError: string | null
  approval: ConversationApproval | null
  question: ConversationQuestion | null
  activities: ConversationItem[]
}

/**
 * One conversation on the phone. Approvals for a conversation running a
 * handoff are refused by the project server, because the gateway never
 * carries the desktop host token; the approval card shows that error.
 */
export function PhoneConversation(props: {
  projectId: string
  conversationId: string
  backHref?: string
}) {
  const path = `/api/agent-conversations/${encodeURIComponent(props.conversationId)}`
  const { mutate: globalMutate } = useSWRConfig()
  const { connected } = usePhoneEvents({ scope: props.projectId })
  const inspection = useSWR(
    [props.projectId, path],
    ([, key]) => apiGet<Inspection>({ path: key }),
    {
      refreshInterval: (data) =>
        data?.conversation.workingSince ? 1500 : connected ? 0 : 5000,
      refreshWhenHidden: false,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )
  const conversation = inspection.data?.conversation
  const [settling, setSettling] = useState(false)
  const [pinning, setPinning] = useState(false)
  const backHref =
    props.backHref ??
    phoneHref({
      name: 'project',
      projectId: props.projectId,
      tab: 'conversations',
    })

  const toggleSettled = async (): Promise<void> => {
    if (!conversation || settling) return
    const nextAction = conversation.archivedAt ? 'unarchive' : 'archive'
    setSettling(true)
    try {
      await apiPost({ path: `${path}/inbox`, body: { action: nextAction } })
      void globalMutate([props.projectId, '/api/agent-conversations'])
      if (nextAction === 'archive') {
        window.location.hash = backHref
        return
      }
      await inspection.mutate()
    } finally {
      setSettling(false)
    }
  }
  const togglePinned = async (): Promise<void> => {
    const snapshot = inspection.data
    if (!snapshot || pinning) return
    const pinned = !snapshot.conversation.pinnedAt
    setPinning(true)
    try {
      await inspection.mutate(
        async (current) => {
          await apiPost({
            path: `${path}/inbox`,
            body: { action: pinned ? 'pin' : 'unpin' },
          })
          return current
        },
        {
          optimisticData: (current) => {
            const base = current ?? snapshot
            return {
              ...base,
              conversation: {
                ...base.conversation,
                pinnedAt: pinned ? new Date().toISOString() : undefined,
              },
            }
          },
          rollbackOnError: true,
          populateCache: false,
          revalidate: true,
        },
      )
      void globalMutate([props.projectId, '/api/agent-conversations'])
    } catch {
      // The optimistic pin rolled back; the button shows the real state again.
    } finally {
      setPinning(false)
    }
  }
  const groups = useMemo(
    () =>
      groupConversationItems([
        ...conversationMessageItems({
          messages: conversation?.messages ?? [],
          isProjectSetup: false,
        }).items,
        ...(inspection.data?.activities ?? []),
      ]),
    [conversation?.messages, inspection.data?.activities],
  )
  const plan = useMemo(
    () => agentPlanFromItems({ items: inspection.data?.activities ?? [] }).plan,
    [inspection.data?.activities],
  )

  // Reading the conversation here clears its unread mark, as on the Mac.
  useEffect(() => {
    if (!conversation?.unread) return
    void apiPost({ path: `${path}/inbox`, body: { action: 'read' } })
      .then(() => {
        void globalMutate([props.projectId, '/api/agent-conversations'])
      })
      .catch(() => undefined)
  }, [conversation?.unread, globalMutate, path, props.projectId])

  return (
    <PhoneChat
      title={
        conversation ? (conversation.title ?? conversation.typeName) : 'Conversation'
      }
      {...(conversation ? { subtitle: conversation.typeName } : {})}
      backHref={backHref}
      headerAction={
        conversation ? (
          <>
            {conversation.archivedAt ? null : (
              <Button
                variant='outline'
                size='icon-lg'
                className='size-11 touch-manipulation'
                aria-label={
                  conversation.pinnedAt ? 'Unpin conversation' : 'Pin conversation'
                }
                aria-pressed={Boolean(conversation.pinnedAt)}
                disabled={pinning}
                onClick={() => void togglePinned()}
              >
                <PinStateIcon pinned={Boolean(conversation.pinnedAt)} />
              </Button>
            )}
            <Button
              variant='outline'
              size='icon-lg'
              className='size-11 touch-manipulation'
              aria-label={
                conversation.archivedAt ? 'Un-settle conversation' : 'Settle conversation'
              }
              disabled={settling}
              onClick={() => void toggleSettled()}
            >
              {settling ? (
                <Loader2Icon className='motion-safe:animate-spin' />
              ) : conversation.archivedAt ? (
                <Undo2 />
              ) : (
                <Check />
              )}
            </Button>
          </>
        ) : undefined
      }
      basePath={path}
      loaded={Boolean(conversation)}
      error={inspection.error}
      refresh={() => inspection.mutate()}
      groups={groups}
      recordedUserTexts={(conversation?.messages ?? [])
        .filter((message) => message.role === 'user')
        .map((message) => message.text)}
      busy={Boolean(inspection.data?.busy)}
      workingSince={conversation?.workingSince ?? null}
      progress={inspection.data?.progress ?? ''}
      plan={plan}
      question={inspection.data?.question ?? null}
      approval={inspection.data?.approval ?? null}
      runtimeError={inspection.data?.runtimeError ?? null}
      attachments={(item) =>
        (
          conversation?.messages.find((message) => message.id === item.id)?.attachments ??
          []
        ).map((file) => ({
          id: file.id,
          name: file.name,
          src: apiUrl(`${path}/attachments/${encodeURIComponent(file.id)}?preview=1`),
        }))
      }
    />
  )
}
