import { useState } from 'react'
import useSWR from 'swr'
import { ChevronRight, Loader2Icon, Plus, X } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from '../../../../lib/utils'
import type { AgentConversation, AgentType } from '../../../../schemas/agentType.schema'
import { apiGet, apiPost } from '../../../../utils/api'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhoneProjectTabs } from '../PhoneProjectTabs/PhoneProjectTabs'
import { phoneHref } from '../phoneRoute/phoneRoute'
import { formatRelativeTime, plainTextPreview } from '../utils/phoneFormat/phoneFormat'

const activityTime = (conversation: AgentConversation): number =>
  Date.parse(conversation.lastActivityAt ?? conversation.updatedAt) || 0

/** A project's conversations, newest first, and the action that starts one. */
export function PhoneConversations(props: { projectId: string; projectName: string }) {
  const conversations = useSWR(
    [props.projectId, '/api/agent-conversations'],
    ([, path]) => apiGet<{ conversations: AgentConversation[] }>({ path }),
    { refreshInterval: 4000 },
  )
  const [choosing, setChoosing] = useState(false)
  const visible = (conversations.data?.conversations ?? [])
    .filter((conversation) => !conversation.archivedAt)
    .sort((a, b) => activityTime(b) - activityTime(a))

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader
        title={props.projectName}
        subtitle='Conversations'
        backHref='#/'
        action={
          <GlassButton
            size='md'
            material={choosing ? 'clear' : 'tinted'}
            icon={choosing ? <X /> : <Plus />}
            aria-label={choosing ? 'Close new conversation picker' : 'New conversation'}
            aria-expanded={choosing}
            className={cn(
              'size-11 touch-manipulation !px-0',
              choosing ? '' : 'bg-primary text-primary-foreground',
            )}
            onClick={() => setChoosing((open) => !open)}
          />
        }
      />
      <PhoneProjectTabs projectId={props.projectId} tab='conversations' />
      <main className='flex flex-col gap-2.5 p-3 pb-[max(env(safe-area-inset-bottom,0px),1rem)]'>
        {choosing ? (
          <NewConversation
            projectId={props.projectId}
            onCancel={() => setChoosing(false)}
          />
        ) : null}
        {conversations.error ? (
          <ErrorState
            message={
              conversations.error instanceof Error
                ? conversations.error.message
                : String(conversations.error)
            }
            onRetry={() => void conversations.mutate()}
          />
        ) : !conversations.data ? (
          [0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className='h-[4.5rem] rounded-xl' />
          ))
        ) : visible.length === 0 && !choosing ? (
          <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>
            No conversations yet. Tap + to start one.
          </p>
        ) : (
          visible.map((conversation) => {
            const last = conversation.messages[conversation.messages.length - 1]
            const preview = last
              ? plainTextPreview({ text: last.text }).text || conversation.typeName
              : conversation.typeName
            return (
              <a
                key={conversation.id}
                href={phoneHref({
                  name: 'conversation',
                  projectId: props.projectId,
                  conversationId: conversation.id,
                })}
                className='flex min-h-[4.5rem] touch-manipulation flex-col justify-center gap-1 rounded-xl border bg-card px-4 py-3 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              >
                <span className='flex items-center gap-2'>
                  {conversation.workingSince ? (
                    <span
                      aria-label='Working'
                      className='size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse'
                    />
                  ) : conversation.unread ? (
                    <span
                      aria-label='Unread'
                      className='size-2 shrink-0 rounded-full bg-info'
                    />
                  ) : null}
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-[15px]',
                      conversation.unread ? 'font-semibold' : 'font-medium',
                    )}
                  >
                    {conversation.title ?? conversation.typeName}
                  </span>
                  <span className='shrink-0 text-xs text-muted-foreground'>
                    {
                      formatRelativeTime({
                        iso: conversation.lastActivityAt ?? conversation.updatedAt,
                      }).label
                    }
                  </span>
                </span>
                <span className='truncate text-sm text-muted-foreground'>{preview}</span>
              </a>
            )
          })
        )}
      </main>
    </div>
  )
}

/** Picks an agent type and creates the conversation; the first message is written in it. */
function NewConversation(props: { projectId: string; onCancel: () => void }) {
  const types = useSWR([props.projectId, '/api/agent-types'], ([, path]) =>
    apiGet<{ types: AgentType[] }>({ path }),
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const startable = (types.data?.types ?? []).filter(
    (type) => !type.archivedAt && type.id !== 'feature-agent' && !type.requiresFeature,
  )

  const start = async (typeId: string): Promise<void> => {
    setBusy(typeId)
    setError(null)
    try {
      const { conversation } = await apiPost<{ conversation: AgentConversation }>({
        path: '/api/agent-conversations',
        body: { typeId },
      })
      window.location.hash = phoneHref({
        name: 'conversation',
        projectId: props.projectId,
        conversationId: conversation.id,
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(null)
    }
  }

  return (
    <section
      aria-label='New conversation'
      className='flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-sm'
    >
      <div className='flex items-center justify-between px-1'>
        <h2 className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
          Start a conversation
        </h2>
        <button
          type='button'
          onClick={props.onCancel}
          className='min-h-8 touch-manipulation rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors active:bg-muted active:text-foreground'
        >
          Cancel
        </button>
      </div>
      {!types.data && !types.error ? (
        <div className='flex flex-col gap-2'>
          <Skeleton className='h-12 rounded-xl' />
          <Skeleton className='h-12 rounded-xl' />
        </div>
      ) : (
        <div className='flex flex-col gap-1.5'>
          {startable.map((type) => {
            const isStarting = busy === type.id
            return (
              <button
                key={type.id}
                type='button'
                disabled={busy !== null}
                onClick={() => void start(type.id)}
                className='flex min-h-12 touch-manipulation items-center gap-3 rounded-xl bg-secondary/70 px-3.5 py-2.5 text-left transition-colors active:bg-secondary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              >
                <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                  <span className='truncate text-sm font-medium'>
                    {isStarting ? 'Starting…' : type.name}
                  </span>
                </span>
                {isStarting ? (
                  <Loader2Icon className='size-4 shrink-0 text-muted-foreground motion-safe:animate-spin' />
                ) : (
                  <ChevronRight
                    aria-hidden='true'
                    className='size-4 shrink-0 text-muted-foreground'
                  />
                )}
              </button>
            )
          })}
        </div>
      )}
      {error || types.error ? (
        <p
          role='alert'
          className='rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive'
        >
          {error ?? String(types.error)}
        </p>
      ) : null}
    </section>
  )
}
