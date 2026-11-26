import { useState } from 'react'
import useSWR from 'swr'
import {
  noAiProviderLabel,
  useConnectedModelLabel,
} from '../../hooks/useConnectedModelLabel/useConnectedModelLabel'
import { ArrowUpRightIcon, BotIcon, LayersIcon, Loader2Icon } from 'lucide-react'
import { cn } from 'cn'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { EmptyState, ErrorState } from '../ui/Ui'
import { Button, buttonVariants } from '../ui/button'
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

// The card is the control, so the Start affordance is visual only and must not
// become a second focusable target.
const cardClassName =
  'flex w-full cursor-pointer items-start gap-2 rounded-xl border border-border/70 bg-card/40 p-3 text-left transition-colors hover:border-border hover:bg-card/70 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60'

const startChipClassName = cn(
  buttonVariants({ variant: 'outline', size: 'sm' }),
  'shrink-0',
)

// A built-in type can be startable too: Task has no feature and no editing.
const isStartable = (props: { type: AgentType }): boolean =>
  !props.type.requiresFeature && !props.type.archivedAt

/**
 * Lists the active agent types that can start a general conversation. The
 * built-in Agent Center type is intentionally absent: it only runs from a
 * feature.
 */
export function AgentTypePicker(props: AgentTypePickerProps) {
  const { connectedModel } = useConnectedModelLabel()
  type TypesResponse = {
    types: AgentType[]
    startDefaults?: Record<string, { modelId: string; effort: string }>
  }
  const typesResource = useSWR<TypesResponse>(
    props.open ? '/api/agent-types' : null,
    (path: string) => apiGet<TypesResponse>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const startModelFor = (type: AgentType): { modelId: string; effort: string } =>
    typesResource.data?.startDefaults?.[type.id] ?? {
      modelId: type.defaultModelId,
      effort: type.defaultEffort,
    }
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
              return entries.map((entry) => {
                if (entry.kind === 'feature') {
                  return (
                    <li key='feature'>
                      <button
                        type='button'
                        aria-labelledby='agent-feature-title agent-feature-action'
                        aria-describedby='agent-feature-description'
                        disabled={startingId !== null}
                        onClick={() => {
                          props.onOpenChange(false)
                          props.onCreateFeature?.()
                        }}
                        className={cardClassName}
                      >
                        <LayersIcon
                          aria-hidden='true'
                          className='mt-0.5 size-4 shrink-0 text-muted-foreground'
                        />
                        <div className='flex min-w-0 flex-1 flex-col gap-1'>
                          <span
                            id='agent-feature-title'
                            className='text-sm font-medium text-foreground'
                          >
                            Feature
                          </span>
                          <span
                            id='agent-feature-description'
                            className='text-xs text-pretty text-muted-foreground'
                          >
                            Plan, implement, and verify work with a feature agent.
                          </span>
                        </div>
                        <span id='agent-feature-action' className='sr-only'>
                          Start
                        </span>
                        <span aria-hidden='true' className={startChipClassName}>
                          Start
                        </span>
                      </button>
                    </li>
                  )
                }

                const id = `agent-type-${entry.type.id}`
                const starting = startingId === entry.type.id
                return (
                  <li key={entry.type.id}>
                    <button
                      type='button'
                      aria-labelledby={`${id}-name ${id}-action`}
                      aria-describedby={
                        entry.type.description
                          ? `${id}-description ${id}-meta`
                          : `${id}-meta`
                      }
                      aria-busy={starting}
                      disabled={startingId !== null && !starting}
                      onClick={() => void start(entry.type)}
                      className={cardClassName}
                    >
                      <BotIcon
                        aria-hidden='true'
                        className='mt-0.5 size-4 shrink-0 text-muted-foreground'
                      />
                      <div className='flex min-w-0 flex-1 flex-col gap-1'>
                        <span
                          id={`${id}-name`}
                          className='truncate text-sm font-medium text-foreground'
                        >
                          {capitalizeName(entry.type.name)}
                        </span>
                        {entry.type.description ? (
                          <span
                            id={`${id}-description`}
                            className='text-xs text-pretty text-muted-foreground'
                          >
                            {entry.type.description}
                          </span>
                        ) : null}
                        <span
                          id={`${id}-meta`}
                          className='text-[11px] text-muted-foreground'
                        >
                          {(() => {
                            const start = startModelFor(entry.type)
                            const running = connectedModel(start.modelId, start.effort)
                            return running
                              ? `${running.modelId} · ${effortLabel(running.effort)} effort`
                              : noAiProviderLabel
                          })()}
                        </span>
                      </div>
                      <span id={`${id}-action`} className='sr-only'>
                        {starting ? 'Starting' : 'Start'}
                      </span>
                      <span aria-hidden='true' className={startChipClassName}>
                        {starting ? (
                          <Loader2Icon aria-hidden='true' className='animate-spin' />
                        ) : null}
                        {starting ? 'Starting…' : 'Start'}
                      </span>
                    </button>
                  </li>
                )
              })
            })()}
          </ul>
        )}

        {startError ? (
          <p role='alert' className='text-sm text-destructive'>
            {startError}
          </p>
        ) : null}

        <div className='flex items-center justify-end gap-2 border-t border-border/60 pt-3'>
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
