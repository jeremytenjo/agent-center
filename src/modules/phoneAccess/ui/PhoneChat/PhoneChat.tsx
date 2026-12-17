import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Square } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Textarea } from '../../../../components/ui/textarea'
import { ErrorState } from '../../../../components/ui/Ui'
import { AgentQuestionCard } from '../../../../components/AgentInteractionCards/AgentInteractionCards'
import {
  ConversationThread,
  type ConversationGroup,
  type ConversationPlan,
  type ConversationThreadActions,
} from '../../../../components/ConversationThread/ConversationThread'
import type {
  ConversationApproval,
  ConversationQuestion,
} from '../../../../hooks/useConversation'
import { useOptimisticMessages } from '../../../../hooks/useOptimisticMessages/useOptimisticMessages'
import { apiPost } from '../../../../utils/api'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'

type Decision = 'accept' | 'acceptForSession' | 'decline'

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * One agent chat on the phone, for a conversation or a feature agent: the
 * shared thread, the agent's pending question or approval, and a composer that
 * sends and stops. Both kinds answer under the same sub-paths of `basePath`
 * (`messages`, `stop`, `questions/<id>`, `approvals/<id>`).
 */
export function PhoneChat(props: {
  title: string
  subtitle?: string
  backHref: string
  basePath: string
  loaded: boolean
  error: unknown
  refresh: () => Promise<unknown>
  groups: ConversationGroup[]
  /** The person's recorded messages, so a sent message stops showing as pending. */
  recordedUserTexts: string[]
  busy: boolean
  workingSince: string | null
  progress: string
  plan: ConversationPlan | null
  question: ConversationQuestion | null
  approval: ConversationApproval | null
  runtimeError?: string | null
  attachments?: ConversationThreadActions['attachments']
}) {
  const optimistic = useOptimisticMessages({
    recorded: props.recordedUserTexts.map((text) => ({ text, attachments: [] })),
  })
  const [draft, setDraft] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [stopping, setStopping] = useState(false)
  const [questionBusy, setQuestionBusy] = useState(false)
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [approvalBusy, setApprovalBusy] = useState<Decision | null>(null)
  const [approvalError, setApprovalError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  // Follow new messages while the person is at the bottom of the thread.
  const messageCount = props.groups.length + optimistic.messages.length
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    if (element.scrollHeight - element.scrollTop - element.clientHeight < 160)
      element.scrollTop = element.scrollHeight
  }, [messageCount, props.busy])

  const send = async (text: string): Promise<void> => {
    const message = text.trim()
    if (!message || props.busy) return
    setActionError(null)
    setDraft('')
    const id = optimistic.append({ text: message })
    try {
      await apiPost({ path: `${props.basePath}/messages`, body: { message } })
      await props.refresh()
    } catch (error) {
      optimistic.markFailed(id, messageOf(error))
    }
  }

  const stop = async (): Promise<void> => {
    setStopping(true)
    setActionError(null)
    try {
      await apiPost({ path: `${props.basePath}/stop`, body: {} })
      await props.refresh()
    } catch (error) {
      setActionError(messageOf(error))
    } finally {
      setStopping(false)
    }
  }

  const answer = async (value: unknown): Promise<void> => {
    if (!props.question || questionBusy) return
    setQuestionBusy(true)
    setQuestionError(null)
    try {
      await apiPost({
        path: `${props.basePath}/questions/${encodeURIComponent(props.question.id)}`,
        body: value,
      })
      await props.refresh()
    } catch (error) {
      setQuestionError(messageOf(error))
    } finally {
      setQuestionBusy(false)
    }
  }

  const respond = async (decision: Decision): Promise<void> => {
    if (!props.approval || approvalBusy) return
    setApprovalBusy(decision)
    setApprovalError(null)
    try {
      await apiPost({
        path: `${props.basePath}/approvals/${encodeURIComponent(props.approval.id)}`,
        body: { decision },
      })
      await props.refresh()
    } catch (error) {
      setApprovalError(messageOf(error))
    } finally {
      setApprovalBusy(null)
    }
  }

  if (props.error && !props.loaded)
    return (
      <div className='flex min-h-dvh flex-col'>
        <PhoneHeader title={props.title} backHref={props.backHref} />
        <div className='p-3'>
          <ErrorState
            message={messageOf(props.error)}
            onRetry={() => void props.refresh()}
          />
        </div>
      </div>
    )

  return (
    <div className='flex h-dvh flex-col'>
      <PhoneHeader
        title={props.title}
        {...(props.subtitle ? { subtitle: props.subtitle } : {})}
        backHref={props.backHref}
      />
      {!props.loaded ? (
        <div className='flex flex-col gap-3 p-3'>
          <Skeleton className='h-16 rounded-xl' />
          <Skeleton className='ml-auto h-10 w-2/3 rounded-xl' />
          <Skeleton className='h-24 rounded-xl' />
        </div>
      ) : (
        <ConversationThread
          compact
          className='min-h-0 flex-1 gap-4 overflow-y-auto px-3 py-3'
          groups={props.groups}
          actions={{
            ...(props.attachments ? { attachments: props.attachments } : {}),
            onRetryMessage: (text) => void send(text),
          }}
          optimisticMessages={optimistic.messages}
          optimisticActions={{
            onRetry: (message) => {
              optimistic.remove(message.id)
              void send(message.text)
            },
            onDelete: (id) => optimistic.remove(id),
          }}
          working={{
            active: props.busy,
            startedAt: props.workingSince,
            progress: props.progress,
          }}
          plan={props.plan}
          question={props.question}
          approval={
            props.approval
              ? {
                  value: props.approval,
                  busy: approvalBusy,
                  error: approvalError,
                  onRespond: (decision) => void respond(decision),
                }
              : null
          }
          scrollRef={scrollRef}
          empty={
            <p className='p-6 text-center text-sm text-muted-foreground'>
              Write the first message below.
            </p>
          }
        />
      )}
      {props.runtimeError ? (
        <p role='alert' className='shrink-0 px-3 text-xs text-pretty text-destructive'>
          {props.runtimeError}
        </p>
      ) : null}
      {actionError ? (
        <p role='alert' className='shrink-0 px-3 text-xs text-pretty text-destructive'>
          {actionError}
        </p>
      ) : null}
      {props.question ? (
        <div className='max-h-[50%] shrink-0 overflow-y-auto px-3 pt-2'>
          <AgentQuestionCard
            key={props.question.id}
            question={props.question}
            busy={questionBusy}
            error={questionError}
            onAnswer={(value) => void answer(value)}
          />
        </div>
      ) : null}
      <form
        className='flex shrink-0 items-end gap-2 border-t bg-background px-3 pt-2 pb-[max(env(safe-area-inset-bottom),0.5rem)]'
        onSubmit={(event) => {
          event.preventDefault()
          void send(draft)
        }}
      >
        <Textarea
          aria-label='Message'
          placeholder={props.busy ? 'The agent is working…' : 'Message the agent…'}
          value={draft}
          rows={1}
          className='max-h-40 min-h-10 flex-1 resize-none text-base'
          disabled={!props.loaded}
          onChange={(event) => setDraft(event.target.value)}
        />
        {props.busy ? (
          <Button
            type='button'
            size='icon-lg'
            variant='secondary'
            aria-label='Stop'
            disabled={stopping}
            onClick={() => void stop()}
          >
            <Square className='size-4' />
          </Button>
        ) : (
          <Button
            type='submit'
            size='icon-lg'
            aria-label='Send'
            disabled={!props.loaded || !draft.trim()}
          >
            <ArrowUp className='size-5' />
          </Button>
        )}
      </form>
    </div>
  )
}
