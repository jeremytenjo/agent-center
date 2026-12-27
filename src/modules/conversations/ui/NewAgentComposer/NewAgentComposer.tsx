import { useRef, useState } from 'react'
import useSWR from 'swr'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  CalendarClockIcon,
  BotIcon,
  BotMessageSquareIcon,
  CheckIcon,
  ChevronDownIcon,
  DatabaseIcon,
  LayersIcon,
  LifeBuoyIcon,
  PenLineIcon,
  SparklesIcon,
  SquareCheckIcon,
  WorkflowIcon,
  type LucideIcon,
} from 'lucide-react'

import { AgentComposer } from '../AgentComposer/AgentComposer'
import { Button } from '../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import {
  CONTENT_AGENT_TYPE_ID,
  CUSTOM_AGENT_CREATOR_TYPE_ID,
  DATABASE_UPDATE_AGENT_TYPE_ID,
  MANAGER_AGENT_TYPE_ID,
  PERSONAL_ASSISTANT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  type AgentType,
} from '../../../../schemas/agentType.schema'
import { SCHEDULED_AGENT_TYPE_ID } from '../../../scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import type {
  AgentModelSettingsView,
  AgentModelTypeDefault,
} from '../../../../schemas/agentModel.schema'
import { connectedModelFor } from '../../../providers/core/agentModels/agentModels'
import { apiGet, apiPost } from '../../../../utils/api/api/api'
import { capitalizeName } from '../../../../utils/lib/formatName/formatName'
import { cn } from 'cn'
import { writeAgentDraft } from '../../lib/agentDrafts/agentDrafts'
import { enqueueConversationMessage } from '../../lib/useConversationQueue/useConversationQueue'
import { composerAttachmentHandlers } from '../../lib/composerAttachmentHandlers/composerAttachmentHandlers'

export type NewAgentComposerProps = {
  onStarted: (props: { conversationId: string }) => void
  /** Adds a Feature entry to the type dropdown that leaves for feature creation. */
  onCreateFeature?: () => void
  autoFocus?: boolean
}

const agentTypeIcons: Record<string, LucideIcon> = {
  task: SquareCheckIcon,
  [SETUP_ASSISTANT_AGENT_TYPE_ID]: LifeBuoyIcon,
  [CONTENT_AGENT_TYPE_ID]: PenLineIcon,
  [MANAGER_AGENT_TYPE_ID]: WorkflowIcon,
  [DATABASE_UPDATE_AGENT_TYPE_ID]: DatabaseIcon,
  [CUSTOM_AGENT_CREATOR_TYPE_ID]: BotMessageSquareIcon,
  [PERSONAL_ASSISTANT_TYPE_ID]: SparklesIcon,
  [SCHEDULED_AGENT_TYPE_ID]: CalendarClockIcon,
}
const iconOf = (type: AgentType | null): LucideIcon =>
  (type && agentTypeIcons[type.id]) ?? BotIcon

type TypesResponse = {
  types: AgentType[]
  startDefaults: Record<string, AgentModelTypeDefault>
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Could not start the conversation.'

// Feature-bound and archived types cannot start a general conversation.
const isStartable = (type: AgentType): boolean =>
  !type.requiresFeature && !type.archivedAt

/** The composer's agent type dropdown, with Feature when the surface offers it. */
function AgentTypeMenu(props: {
  types: AgentType[]
  selected: AgentType | null
  loaded: boolean
  disabled: boolean
  onSelect: (type: AgentType) => void
  onCreateFeature?: () => void
}) {
  const SelectedIcon = iconOf(props.selected)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          size='sm'
          variant='ghost'
          className='min-w-0 max-w-[calc(100%-2.5rem)] gap-1 rounded-full'
          aria-label={
            props.selected
              ? `Agent type: ${capitalizeName(props.selected.name)}`
              : 'Choose an agent type'
          }
          disabled={props.disabled || !props.loaded || props.types.length === 0}
        >
          <SelectedIcon data-icon='inline-start' />
          <span className='truncate'>
            {props.selected
              ? capitalizeName(props.selected.name)
              : props.loaded
                ? 'No agent types'
                : 'Loading…'}
          </span>
          <ChevronDownIcon data-icon='inline-end' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start' side='top' className='max-w-80 min-w-56'>
        {props.types.map((type) => {
          const TypeIcon = iconOf(type)
          return (
            <DropdownMenuItem
              key={type.id}
              onSelect={() => props.onSelect(type)}
              className='flex items-start gap-2'
            >
              <TypeIcon aria-hidden='true' className='mt-0.5 size-4 shrink-0' />
              <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
                <span className='truncate'>{capitalizeName(type.name)}</span>
                {type.description ? (
                  <span className='text-xs text-pretty text-muted-foreground'>
                    {type.description}
                  </span>
                ) : null}
              </div>
              <CheckIcon
                aria-hidden='true'
                className={cn(
                  'mt-0.5 size-4 shrink-0',
                  type.id !== props.selected?.id && 'invisible',
                )}
              />
            </DropdownMenuItem>
          )
        })}
        {props.onCreateFeature ? (
          <DropdownMenuItem
            onSelect={() => props.onCreateFeature?.()}
            className='flex items-start gap-2'
          >
            <LayersIcon aria-hidden='true' className='mt-0.5 size-4 shrink-0' />
            <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
              <span className='truncate'>Feature</span>
              <span className='text-xs text-pretty text-muted-foreground'>
                Plan, implement, and verify work with a feature agent.
              </span>
            </div>
            <CheckIcon aria-hidden='true' className='invisible mt-0.5 size-4 shrink-0' />
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href='#/agent-center/agent-types'>Manage types</a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * A composer for starting a new agent conversation. The conversation is only
 * created when the first message is sent, using the agent type chosen in the
 * composer's type dropdown.
 */
export function NewAgentComposer(props: NewAgentComposerProps) {
  const typesResource = useSWR<TypesResponse>(
    '/api/agent-types',
    (path: string) => apiGet<TypesResponse>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  // Task leads the list: it is the default for a new agent.
  const types = (typesResource.data?.types ?? [])
    .filter(isStartable)
    .sort((a, b) => Number(b.id === 'task') - Number(a.id === 'task'))
  const [chosenTypeId, setChosenTypeId] = useState<string | null>(null)
  const selectedType =
    types.find((type) => type.id === chosenTypeId) ??
    types.find((type) => type.id === 'task') ??
    types[0] ??
    null

  const models = useSWR<AgentModelSettingsView>('/api/agent-models', (path: string) =>
    apiGet<AgentModelSettingsView>({ path }),
  )
  const settings = models.data
  const [override, setOverride] = useState<AgentModelTypeDefault | null>(null)
  const start = selectedType && typesResource.data?.startDefaults[selectedType.id]
  const choice =
    settings &&
    start &&
    connectedModelFor({
      models: settings.models,
      defaultModelId: settings.defaultModelId,
      defaultEffort: settings.defaultEffort,
      modelId: override?.modelId ?? start.modelId,
      effort: override?.effort ?? start.effort,
    })

  const [draft, setDraft] = useState('')
  const [attachments, setAttachments] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const attachmentHandlers = composerAttachmentHandlers({
    attachments,
    setAttachments,
    onError: setError,
  }).handlers
  const sendingRef = useRef(false)

  const send = async (): Promise<void> => {
    const text = draft.trim()
    if (!selectedType || (!text && attachments.length === 0) || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    setError(null)
    let conversationId: string | null = null
    try {
      const created = await apiPost<{ conversation: { id: string } }>({
        path: '/api/agent-conversations',
        body: {
          typeId: selectedType.id,
          modelId: choice?.modelId,
          effort: choice?.effort,
        },
      })
      conversationId = created.conversation.id
      // The conversation pane sends the first message from its queue, so the
      // message and the working state show at once while the agent starts.
      await enqueueConversationMessage({
        conversationId,
        message: { id: `queued-${Date.now()}`, text, files: attachments },
      })
      setDraft('')
      setAttachments([])
      props.onStarted({ conversationId })
    } catch (caught) {
      if (conversationId) {
        // The conversation exists but the message did not send: open it with
        // the text restored as its draft so nothing typed is lost.
        writeAgentDraft('conversation', conversationId, text)
        setDraft('')
        setAttachments([])
        props.onStarted({ conversationId })
      } else {
        setError(messageOf(caught))
      }
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  const typeMenu = (
    <AgentTypeMenu
      types={types}
      selected={selectedType}
      loaded={Boolean(typesResource.data)}
      disabled={sending}
      onSelect={(type) => {
        if (type.id !== selectedType?.id) setOverride(null)
        setChosenTypeId(type.id)
      }}
      onCreateFeature={props.onCreateFeature}
    />
  )

  return (
    <div className='flex flex-col gap-2'>
      <AgentComposer
        variant='compact'
        value={draft}
        onChange={setDraft}
        onCommand={(command) => {
          if (command === 'clear') setDraft('')
        }}
        availableCommands={['clear']}
        attachments={attachments}
        onAddAttachments={attachmentHandlers.onAddAttachments}
        onRemoveAttachment={attachmentHandlers.onRemoveAttachment}
        onReplaceAttachment={attachmentHandlers.onReplaceAttachment}
        leadingControls={typeMenu}
        model={
          settings && start
            ? {
                settings,
                modelId: choice?.modelId,
                effort: choice?.effort,
                disabled: sending,
                onChange: (modelId) =>
                  setOverride({ modelId, effort: choice?.effort ?? start.effort }),
                onEffortChange: (effort) =>
                  setOverride({ modelId: choice?.modelId ?? start.modelId, effort }),
              }
            : null
        }
        onSend={() => void send()}
        sendDisabled={
          sending || !selectedType || (!draft.trim() && attachments.length === 0)
        }
        composerDisabled={sending}
        sending={sending}
        autoFocus={props.autoFocus}
        ariaLabel='Message a new agent'
        placeholder='Ask a new agent anything…'
        maxLength={12000}
      />
      {error || typesResource.error || models.error ? (
        <ErrorMessage message={error ?? messageOf(typesResource.error ?? models.error)} />
      ) : null}
    </div>
  )
}
