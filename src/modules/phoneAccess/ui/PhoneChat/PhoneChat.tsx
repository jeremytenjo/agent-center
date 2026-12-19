import { type ReactNode, useEffect, useRef, useState } from 'react'
import { AlertCircle, ArrowDown, MessageSquare, X } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import { Skeleton } from '../../../../components/ui/skeleton'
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
import { PhoneComposer } from './PhoneComposer/PhoneComposer'
import { useVisualViewport } from './useVisualViewport/useVisualViewport'

const readDraft = (key: string): string => {
  try {
    return sessionStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

const saveDraft = (key: string, value: string): void => {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
}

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
  headerAction?: ReactNode
}) {
  const optimistic = useOptimisticMessages({
    recorded: props.recordedUserTexts.map((text) => ({ text, attachments: [] })),
  })
  const draftKey = `phone-draft:${props.basePath}`
  const [draft, setDraft] = useState(() => readDraft(draftKey))
  const [actionError, setActionError] = useState<string | null>(null)
  const [stopping, setStopping] = useState(false)
  const [questionBusy, setQuestionBusy] = useState(false)
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [approvalBusy, setApprovalBusy] = useState<Decision | null>(null)
  const [approvalError, setApprovalError] = useState<string | null>(null)
  const [showJumpToBottom, setShowJumpToBottom] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const viewport = useVisualViewport()

  const updateDraft = (value: string) => {
    setDraft(value)
    saveDraft(draftKey, value)
  }

  // Follow new messages (and keyboard open) while the person is near the bottom.
  const messageCount = props.groups.length + optimistic.messages.length
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    if (element.scrollHeight - element.scrollTop - element.clientHeight < 160)
      element.scrollTop = element.scrollHeight
  }, [messageCount, props.busy, viewport.height])

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const onScroll = () => {
      const distance = element.scrollHeight - element.scrollTop - element.clientHeight
      setShowJumpToBottom(distance > 200)
    }
    onScroll()
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => element.removeEventListener('scroll', onScroll)
  }, [props.loaded, messageCount])

  const send = async (text: string): Promise<void> => {
    const message = text.trim()
    if (!message || props.busy) return
    setActionError(null)
    updateDraft('')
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
    <div
      className='flex h-dvh flex-col overflow-hidden'
      style={viewport.height ? { height: `${viewport.height}px` } : undefined}
    >
      <PhoneHeader
        title={props.title}
        {...(props.busy
          ? {
              subtitle: props.progress || props.subtitle || 'Working…',
              status: 'working' as const,
            }
          : props.subtitle
            ? { subtitle: props.subtitle }
            : {})}
        backHref={props.backHref}
        action={props.headerAction}
      />
      {!props.loaded ? (
        <div className='flex flex-1 flex-col gap-3 p-3'>
          <Skeleton className='h-16 rounded-xl' />
          <Skeleton className='ml-auto h-10 w-2/3 rounded-xl' />
          <Skeleton className='h-24 rounded-xl' />
        </div>
      ) : (
        <div className='relative flex min-h-0 flex-1 flex-col'>
          <ConversationThread
            compact
            className='min-h-0 flex-1 gap-4 overflow-y-auto overscroll-y-contain px-3 py-3'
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
              <div className='flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center'>
                <span
                  aria-hidden='true'
                  className='flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground'
                >
                  <MessageSquare className='size-5' />
                </span>
                <p className='text-sm text-pretty text-muted-foreground'>
                  Write a message below to start the conversation.
                </p>
              </div>
            }
          />
          {showJumpToBottom ? (
            <GlassButton
              type='button'
              size='md'
              icon={<ArrowDown />}
              aria-label='Jump to latest message'
              onClick={() =>
                scrollRef.current?.scrollTo({
                  top: scrollRef.current.scrollHeight,
                  behavior: 'smooth',
                })
              }
              className='absolute right-3 bottom-3 size-11 touch-manipulation !px-0 shadow-lg'
            />
          ) : null}
        </div>
      )}
      {props.runtimeError ? (
        <div
          role='alert'
          className='mx-3 mb-2 flex shrink-0 items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive'
        >
          <AlertCircle aria-hidden='true' className='mt-0.5 size-3.5 shrink-0' />
          <span className='min-w-0 flex-1'>{props.runtimeError}</span>
        </div>
      ) : null}
      {actionError ? (
        <div
          role='alert'
          className='mx-3 mb-2 flex shrink-0 items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive'
        >
          <AlertCircle aria-hidden='true' className='mt-0.5 size-3.5 shrink-0' />
          <span className='min-w-0 flex-1'>{actionError}</span>
          <button
            type='button'
            aria-label='Dismiss error'
            onClick={() => setActionError(null)}
            className='-my-1 -mr-1 flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-lg hover:bg-destructive/15'
          >
            <X className='size-3.5' />
          </button>
        </div>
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
      <PhoneComposer
        draft={draft}
        onDraftChange={updateDraft}
        onSend={() => void send(draft)}
        onStop={() => void stop()}
        busy={props.busy}
        stopping={stopping}
        disabled={!props.loaded}
        keyboardOpen={viewport.keyboardOpen}
      />
    </div>
  )
}
