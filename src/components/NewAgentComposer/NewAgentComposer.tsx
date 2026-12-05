import { useRef, useState } from 'react'
import useSWR from 'swr'
import { BotIcon, CheckIcon, ChevronDownIcon } from 'lucide-react'

import { AgentComposer } from '../AgentComposer/AgentComposer'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import type { AgentType } from '../../schemas/agentType.schema'
import { apiGet, apiPost } from '../../utils/api'
import { capitalizeName } from '../../lib/formatName'
import { writeAgentDraft } from '../../lib/agentDrafts'
import {
  attachmentLimitError,
  attachmentsFit,
  encodeAttachments,
} from '../../lib/chatAttachments/chatAttachments'

export type NewAgentComposerProps = {
  onStarted: (props: { conversationId: string }) => void
  autoFocus?: boolean
}

type TypesResponse = { types: AgentType[] }

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Could not start the conversation.'

// Feature-bound and archived types cannot start a general conversation.
const isStartable = (type: AgentType): boolean => !type.requiresFeature && !type.archivedAt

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
  const types = (typesResource.data?.types ?? []).filter(isStartable)
  const [chosenTypeId, setChosenTypeId] = useState<string | null>(null)
  const selectedType =
    types.find((type) => type.id === chosenTypeId) ??
    types.find((type) => type.id === 'task') ??
    types[0] ??
    null

  const [draft, setDraft] = useState('')
  const [attachments, setAttachments] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
        body: { typeId: selectedType.id },
      })
      conversationId = created.conversation.id
      const encoded = await encodeAttachments({ files: attachments })
      await apiPost({
        path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/messages`,
        body: { message: text, attachments: encoded.attachments },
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
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          size='sm'
          variant='ghost'
          className='min-w-0 gap-1 rounded-full'
          aria-label={
            selectedType
              ? `Agent type: ${capitalizeName(selectedType.name)}`
              : 'Choose an agent type'
          }
          disabled={sending || !typesResource.data || types.length === 0}
        >
          <BotIcon data-icon='inline-start' />
          <span className='truncate'>
            {selectedType
              ? capitalizeName(selectedType.name)
              : typesResource.data
                ? 'No agent types'
                : 'Loading…'}
          </span>
          <ChevronDownIcon data-icon='inline-end' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start' side='top' className='min-w-56'>
        {types.map((type) => (
          <DropdownMenuItem
            key={type.id}
            onSelect={() => setChosenTypeId(type.id)}
            className='flex items-start gap-2'
          >
            <CheckIcon
              aria-hidden='true'
              className={
                type.id === selectedType?.id ? 'mt-0.5 size-4' : 'invisible mt-0.5 size-4'
              }
            />
            <div className='flex min-w-0 flex-col gap-0.5'>
              <span className='truncate'>{capitalizeName(type.name)}</span>
              {type.description ? (
                <span className='text-xs text-pretty text-muted-foreground'>
                  {type.description}
                </span>
              ) : null}
            </div>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href='#/agent-center/agent-types'>Manage types</a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
        onAddAttachments={(files) => {
          if (!attachmentsFit({ files: [...attachments, ...files] })) {
            setError(attachmentLimitError)
            return
          }
          setError(null)
          setAttachments((current) => [...current, ...files])
        }}
        onRemoveAttachment={(index) =>
          setAttachments((current) => current.filter((_, i) => i !== index))
        }
        onReplaceAttachment={(index, file) => {
          const next = attachments.map((item, i) => (i === index ? file : item))
          if (!attachmentsFit({ files: next })) {
            setError(attachmentLimitError)
            return
          }
          setError(null)
          setAttachments(next)
        }}
        leadingControls={typeMenu}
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
      {error || typesResource.error ? (
        <p role='alert' className='text-sm text-destructive'>
          {error ?? messageOf(typesResource.error)}
        </p>
      ) : null}
    </div>
  )
}
