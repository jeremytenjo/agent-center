import { useState } from 'react'
import useSWR from 'swr'
import { Plus } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import type { AgentConversation, AgentType } from '../../../../schemas/agentType.schema'
import { apiGet, apiPost } from '../../../../utils/api'
import { cn } from '../../../../lib/utils'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhoneProjectTabs } from '../PhoneProjectTabs/PhoneProjectTabs'
import { phoneHref } from '../phoneRoute/phoneRoute'

const activityTime = (conversation: AgentConversation): number =>
  Date.parse(conversation.lastActivityAt ?? conversation.updatedAt) || 0

const relativeTime = (iso: string): string => {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}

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
            material='tinted'
            icon={<Plus />}
            aria-label='New conversation'
            className='w-10 !px-0 bg-primary text-primary-foreground'
            onClick={() => setChoosing(true)}
          />
        }
      />
      <PhoneProjectTabs projectId={props.projectId} tab='conversations' />
      <main className='flex flex-col gap-2 p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]'>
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
            <Skeleton key={index} className='h-16 rounded-xl' />
          ))
        ) : visible.length === 0 && !choosing ? (
          <p className='p-6 text-center text-sm text-pretty text-muted-foreground'>
            No conversations yet. Start one with the plus button.
          </p>
        ) : (
          visible.map((conversation) => {
            const last = conversation.messages[conversation.messages.length - 1]
            return (
              <a
                key={conversation.id}
                href={phoneHref({
                  name: 'conversation',
                  projectId: props.projectId,
                  conversationId: conversation.id,
                })}
                className='flex min-h-16 flex-col gap-1 rounded-xl border bg-card px-4 py-3 active:bg-muted'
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
                      'min-w-0 flex-1 truncate',
                      conversation.unread ? 'font-semibold' : 'font-medium',
                    )}
                  >
                    {conversation.title ?? conversation.typeName}
                  </span>
                  <span className='shrink-0 text-xs text-muted-foreground'>
                    {relativeTime(conversation.lastActivityAt ?? conversation.updatedAt)}
                  </span>
                </span>
                <span className='truncate text-sm text-muted-foreground'>
                  {last ? last.text : conversation.typeName}
                </span>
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
      className='flex flex-col gap-2 rounded-xl border bg-card p-3'
    >
      <div className='flex items-center justify-between'>
        <h2 className='text-sm font-medium'>Start a conversation with</h2>
        <Button variant='ghost' size='sm' onClick={props.onCancel}>
          Cancel
        </Button>
      </div>
      {!types.data && !types.error ? <Skeleton className='h-10 rounded-lg' /> : null}
      {startable.map((type) => (
        <Button
          key={type.id}
          variant='secondary'
          size='lg'
          className='justify-start'
          disabled={busy !== null}
          onClick={() => void start(type.id)}
        >
          {busy === type.id ? 'Starting…' : type.name}
        </Button>
      ))}
      {error || types.error ? (
        <p role='alert' className='text-sm text-destructive'>
          {error ?? String(types.error)}
        </p>
      ) : null}
    </section>
  )
}
