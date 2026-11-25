import { useState } from 'react'
import useSWR from 'swr'
import { ArrowUpRightIcon, BotIcon, LayersIcon, Loader2Icon } from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { EmptyState, ErrorState } from '../ui/Ui'
import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'
import type { AgentType } from '../../schemas/agentType.schema'
import { apiGet, apiPost } from '../../utils/api'
import { capitalizeName } from '../../lib/formatName'

export type AgentTypePickerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onStarted: (props: { conversationId: string }) => void
  onCreateFeature?: () => void
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The agent type request failed.'

const effortLabel = (value: string): string =>
  `${value.charAt(0).toUpperCase()}${value.slice(1)}`

// A built-in type can be startable too: Task has no feature and no editing.
const isStartable = (props: { type: AgentType }): boolean =>
  !props.type.requiresFeature && !props.type.archivedAt

/**
 * Lists the active agent types that can start a general conversation. The
 * built-in Feature Manager type is intentionally absent: it only runs from a
 * feature.
 */
export function AgentTypePicker(props: AgentTypePickerProps) {
  const typesResource = useSWR<{ types: AgentType[] }>(
    props.open ? '/api/agent-types' : null,
    (path: string) => apiGet<{ types: AgentType[] }>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const [startingId, setStartingId] = useState<string | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const types = (typesResource.data?.types ?? []).filter((type) => isStartable({ type }))

  const start = async (type: AgentType): Promise<void> => {
    if (startingId) return
    setStartingId(type.id)
    setStartError(null)
    try {
      const result = await apiPost<{ conversation: { id: string } }>({
        path: '/api/agent-conversations',
        body: { typeId: type.id },
      })
      props.onOpenChange(false)
      props.onStarted({ conversationId: result.conversation.id })
    } catch (error) {
      setStartError(messageOf(error))
    } finally {
      setStartingId(null)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>New agent</DialogTitle>
          <DialogDescription>
            Create a feature or start a conversation from a saved agent type.
          </DialogDescription>
        </DialogHeader>

        {typesResource.error ? (
          <ErrorState
            message={messageOf(typesResource.error)}
            onRetry={() => void typesResource.mutate()}
          />
        ) : !typesResource.data ? (
          <div
            className='flex flex-col gap-2'
            role='status'
            aria-label='Loading agent types'
          >
            <Skeleton className='h-16 w-full' />
            <Skeleton className='h-16 w-full' />
          </div>
        ) : types.length === 0 && !props.onCreateFeature ? (
          <EmptyState
            title='No agent types yet'
            body='Create an agent type with its own name, system prompt, model, and effort to start a conversation.'
            action={
              <Button asChild size='sm'>
                <a href='#/agent-center/agent-types'>Create an agent type</a>
              </Button>
            }
          />
        ) : (
          <ul aria-label='Agent types' className='flex flex-col gap-2'>
            {(() => {
              const task = types.find((type) => type.id === 'task')
              const remaining = types.filter((type) => type.id !== 'task')
              const entries: Array<
                { kind: 'feature' } | { kind: 'type'; type: AgentType }
              > = [
                ...(task ? [{ kind: 'type' as const, type: task }] : []),
                ...(props.onCreateFeature ? [{ kind: 'feature' as const }] : []),
                ...remaining.map((type) => ({ kind: 'type' as const, type })),
              ]
              return entries.map((entry) =>
                entry.kind === 'feature' ? (
                  <li key='feature'>
                    <div className='flex items-start gap-2 rounded-xl border border-border/70 bg-card/40 p-3'>
                      <LayersIcon
                        aria-hidden='true'
                        className='mt-0.5 size-4 shrink-0 text-muted-foreground'
                      />
                      <div className='flex min-w-0 flex-1 flex-col gap-1'>
                        <span className='text-sm font-medium text-foreground'>
                          Feature
                        </span>
                        <span className='text-xs text-pretty text-muted-foreground'>
                          Plan, implement, and verify work with a feature agent.
                        </span>
                      </div>
                      <Button
                        type='button'
                        size='sm'
                        variant='outline'
                        className='shrink-0'
                        disabled={startingId !== null}
                        onClick={() => {
                          props.onOpenChange(false)
                          props.onCreateFeature?.()
                        }}
                      >
                        Start
                      </Button>
                    </div>
                  </li>
                ) : (
                  <li key={entry.type.id}>
                    <div className='flex items-start gap-2 rounded-xl border border-border/70 bg-card/40 p-3'>
                      <BotIcon
                        aria-hidden='true'
                        className='mt-0.5 size-4 shrink-0 text-muted-foreground'
                      />
                      <div className='flex min-w-0 flex-1 flex-col gap-1'>
                        <span className='truncate text-sm font-medium text-foreground'>
                          {capitalizeName(entry.type.name)}
                        </span>
                        {entry.type.description ? (
                          <span className='text-xs text-pretty text-muted-foreground'>
                            {entry.type.description}
                          </span>
                        ) : null}
                        <span className='text-[11px] text-muted-foreground'>
                          {entry.type.defaultModelId} ·{' '}
                          {effortLabel(entry.type.defaultEffort)} effort
                        </span>
                      </div>
                      <Button
                        type='button'
                        size='sm'
                        variant='outline'
                        className='shrink-0'
                        disabled={startingId !== null}
                        onClick={() => void start(entry.type)}
                      >
                        {startingId === entry.type.id ? (
                          <Loader2Icon aria-hidden='true' className='animate-spin' />
                        ) : null}
                        {startingId === entry.type.id ? 'Starting…' : 'Start'}
                      </Button>
                    </div>
                  </li>
                ),
              )
            })()}
          </ul>
        )}

        {startError ? (
          <p role='alert' className='text-sm text-destructive'>
            {startError}
          </p>
        ) : null}

        <div className='flex items-center justify-between gap-2 border-t border-border/60 pt-3'>
          <span className='text-xs text-muted-foreground'>
            Prompts are configuration, not permissions.
          </span>
          <a
            href='#/agent-center/agent-types'
            className='inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline'
            onClick={() => props.onOpenChange(false)}
          >
            Manage types
            <ArrowUpRightIcon aria-hidden='true' className='size-3' />
          </a>
        </div>
      </DialogContent>
    </Dialog>
  )
}
