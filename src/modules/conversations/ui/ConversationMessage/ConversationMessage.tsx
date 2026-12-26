import { useMemo, useState, type ReactNode } from 'react'

import {
  CheckIcon,
  ClockIcon,
  CopyIcon,
  LinkIcon,
  PencilIcon,
  RefreshCwIcon,
  Trash2Icon,
} from 'lucide-react'
import { ChatAttachment as SharedChatAttachment } from '../ChatAttachment/ChatAttachment'

import { conversationItemImage } from '../../lib/conversationItemImage/conversationItemImage'
import { NativeShareButton } from '../../../../components/ui/NativeShareButton/NativeShareButton'
import { Button } from '../../../../components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../../../components/ui/tooltip'
import type { AgentConversationCta } from '../../../../schemas/agentType.schema'
import { type ConversationItem } from '../../lib/useConversation/useConversation'

import {
  featureChatAttachmentToken,
  parseFeatureChatAttachments,
} from '../../lib/featureChatAttachments/featureChatAttachments'
import { parseConversationError } from '../../lib/parseConversationError/parseConversationError'
import { cn } from 'cn'

import { HandoffMessageCard } from './HandoffMessageCard/HandoffMessageCard'
import { MessageOptionsCard } from './MessageOptionsCard/MessageOptionsCard'
import { MessageText, ChatImage } from './MessageText/MessageText'
import { parseMessageOptions } from '../../lib/parseMessageOptions/parseMessageOptions'
import {
  ConversationErrorText,
  ChatAttachment,
} from './ConversationMessageParts/ConversationMessageParts'
import { ErrorFixLinks } from '../../../../components/ui/ErrorFixLinks/ErrorFixLinks'

export const conversationItemText = (item: ConversationItem): string =>
  typeof item.text === 'string'
    ? item.text
    : (item.content ?? [])
        .filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .join('\n')

export function ConversationMessage(props: {
  item: ConversationItem
  featureId: string
  agentId: string | null
  compact: boolean
  attachments?: { id: string; name: string; src: string }[]
  onEditMessage?: (text: string, attachmentNames?: string[]) => void
  onRetryMessage?: (text: string, attachmentNames: string[]) => void
  onRegenerate?: () => void
  onDeleteMessage?: (id: string) => void
  onCta?: (cta: AgentConversationCta) => void
  interactiveOptions?: boolean
  onSendReply?: (text: string) => void
}) {
  const text = conversationItemText(props.item)
  const isUser = props.item.type === 'userMessage'
  const attachmentNames = props.attachments
    ? props.attachments.map((file) => file.id)
    : isUser
      ? parseFeatureChatAttachments({ text }).attachments.map((attachment) =>
          featureChatAttachmentToken({ attachment }),
        )
      : []
  const displayText = isUser
    ? text
        .replace(/^Attached(?:\s+file)?\b.*$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : text
  const isError = props.item.type === 'errorMessage'
  const parsedError = useMemo(
    () => (isError ? parseConversationError({ text: displayText }) : null),
    [displayText, isError],
  )
  const canParseOptions = Boolean(
    props.interactiveOptions &&
    props.onSendReply &&
    !isUser &&
    !isError &&
    !props.item.provenance &&
    displayText,
  )
  const parsedOptions = useMemo(
    () => (canParseOptions ? parseMessageOptions({ text: displayText }).options : null),
    [canParseOptions, displayText],
  )
  const image = conversationItemImage(props.item)
  if (!text && !image && attachmentNames.length === 0) return null
  // A user-role message with handoff provenance came from a Manager or Agent Center, never the person.
  const label =
    isUser && props.item.provenance
      ? 'Agent Center'
      : isUser
        ? 'You'
        : isError
          ? 'Error'
          : 'Agent'
  const className = messageClassName({ compact: props.compact, isUser, isError })
  const time = props.item.createdAt
    ? new Date(props.item.createdAt).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''
  const messageBody = displayText ? (
    <MessageBody
      displayText={displayText}
      parsedError={parsedError}
      parsedOptions={parsedOptions}
      onSendReply={props.onSendReply}
      itemId={props.item.id}
      featureId={props.featureId}
      agentId={props.agentId}
    />
  ) : null
  return (
    <TooltipProvider delayDuration={250}>
      <div id={`message-${props.item.id}`} className='group flex flex-col'>
        <div className={className}>
          <span className='sr-only'>{label}: </span>
          {props.compact ? null : (
            <div className='mb-1 text-xs font-medium text-muted-foreground'>{label}</div>
          )}
          {props.item.provenance ? (
            <HandoffMessageCard
              marker={props.item.handoff}
              provenance={props.item.provenance}
            >
              {messageBody}
            </HandoffMessageCard>
          ) : (
            messageBody
          )}
          {attachmentNames.length ? (
            <MessageAttachments
              attachments={props.attachments}
              attachmentNames={attachmentNames}
              featureId={props.featureId}
            />
          ) : null}
          {isError ? (
            <ErrorFixLinks
              message={parsedError?.message ?? displayText}
              className='mt-2'
            />
          ) : null}
          {!isUser && props.item.ctas?.length ? (
            <MessageCtas ctas={props.item.ctas} onCta={props.onCta} />
          ) : null}
          {image ? (
            <ChatImage
              src={image}
              alt={
                props.item.type === 'imageView' || props.item.type === 'imageGeneration'
                  ? 'Generated image'
                  : undefined
              }
              featureId={props.featureId}
              agentId={props.agentId}
            />
          ) : null}
        </div>
        {displayText || attachmentNames.length ? (
          <MessageActions
            item={props.item}
            isUser={isUser}
            displayText={displayText}
            attachmentNames={attachmentNames}
            time={time}
            onEditMessage={props.onEditMessage}
            onRetryMessage={props.onRetryMessage}
            onRegenerate={props.onRegenerate}
            onDeleteMessage={props.onDeleteMessage}
          />
        ) : null}
      </div>
    </TooltipProvider>
  )
}

function MessageBody(props: {
  displayText: string
  parsedError: ReturnType<typeof parseConversationError>
  parsedOptions: ReturnType<typeof parseMessageOptions>['options']
  onSendReply?: (text: string) => void
  itemId: string
  featureId: string
  agentId: string | null
}) {
  if (props.parsedError) return <ConversationErrorText error={props.parsedError} />
  if (props.parsedOptions && props.onSendReply) {
    return (
      <div className='flex flex-col gap-3'>
        {props.parsedOptions.introMarkdown ? (
          <MessageText
            text={props.parsedOptions.introMarkdown}
            featureId={props.featureId}
            agentId={props.agentId}
          />
        ) : null}
        <MessageOptionsCard
          key={props.itemId}
          parsed={props.parsedOptions}
          onSubmit={props.onSendReply}
        />
        {props.parsedOptions.outroMarkdown ? (
          <MessageText
            text={props.parsedOptions.outroMarkdown}
            featureId={props.featureId}
            agentId={props.agentId}
          />
        ) : null}
      </div>
    )
  }
  return (
    <MessageText
      text={props.displayText}
      featureId={props.featureId}
      agentId={props.agentId}
    />
  )
}

function messageClassName(props: {
  compact: boolean
  isUser: boolean
  isError: boolean
}) {
  const { isUser, isError } = props
  return props.compact
    ? isUser
      ? 'ml-auto max-w-[85%] rounded-2xl bg-muted px-3 py-2 text-xs'
      : isError
        ? 'rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive'
        : 'text-xs leading-relaxed'
    : isError
      ? 'rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive'
      : 'rounded-md border p-3 text-xs'
}

function MessageAttachments(props: {
  attachments?: { id: string; name: string; src: string }[]
  attachmentNames: string[]
  featureId: string
}) {
  const { attachmentNames } = props
  return (
    <div className='mt-2 flex flex-wrap items-start gap-2'>
      {props.attachments
        ? props.attachments.map((file) => (
            <SharedChatAttachment
              key={file.id}
              src={file.src}
              name={file.name}
              thumbnail={attachmentNames.length > 1}
            />
          ))
        : attachmentNames.map((name) => (
            <ChatAttachment
              key={name}
              featureId={props.featureId}
              name={name}
              thumbnail={attachmentNames.length > 1}
            />
          ))}
    </div>
  )
}

function MessageCtas(props: {
  ctas: AgentConversationCta[]
  onCta?: (cta: AgentConversationCta) => void
}) {
  return (
    <div className='mt-2 flex flex-col gap-1.5'>
      {props.ctas.map((cta) => (
        <Button
          key={cta.id}
          type='button'
          variant={cta.tone === 'primary' ? 'default' : 'outline'}
          className='h-auto w-full max-w-xs justify-start px-3 py-2 text-left'
          disabled={!props.onCta}
          onClick={() => props.onCta?.(cta)}
        >
          <span className='flex min-w-0 flex-col items-start'>
            <span className='text-sm font-medium'>{cta.label}</span>
            {cta.description ? (
              <span className='text-[11px] font-normal text-muted-foreground'>
                {cta.description}
              </span>
            ) : null}
          </span>
        </Button>
      ))}
    </div>
  )
}

const actionClass =
  'rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'

function MessageActionButton(props: {
  label: string
  tooltip: string
  className?: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type='button'
          aria-label={props.label}
          className={props.className ?? actionClass}
          onClick={props.onClick}
        >
          {props.children}
        </button>
      </TooltipTrigger>
      <TooltipContent side='bottom'>{props.tooltip}</TooltipContent>
    </Tooltip>
  )
}

/** Copy, share, delete, link, retry, edit and regenerate, with the message time. */
function MessageActions(props: {
  item: ConversationItem
  isUser: boolean
  displayText: string
  attachmentNames: string[]
  time: string
  onEditMessage?: (text: string, attachmentNames?: string[]) => void
  onRetryMessage?: (text: string, attachmentNames: string[]) => void
  onRegenerate?: () => void
  onDeleteMessage?: (id: string) => void
}) {
  const [copied, setCopied] = useState(false)
  const { isUser, displayText, attachmentNames, time } = props
  return (
    <div
      className={cn(
        'mt-1 flex items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
        isUser ? 'justify-end' : 'justify-start',
      )}
    >
      <MessageActionButton
        label='Copy message'
        tooltip={copied ? 'Copied' : 'Copy message'}
        onClick={() => {
          void navigator.clipboard?.writeText(displayText)
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1200)
        }}
      >
        {copied ? <CheckIcon className='size-3' /> : <CopyIcon className='size-3' />}
      </MessageActionButton>
      {displayText && typeof window !== 'undefined' ? (
        <NativeShareButton
          appearance='message-action'
          label='Share message'
          data={{ text: displayText, url: window.location.href }}
        />
      ) : null}
      {props.onDeleteMessage ? (
        <MessageActionButton
          label='Delete message'
          tooltip='Delete message'
          className='rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
          onClick={() => props.onDeleteMessage?.(props.item.id)}
        >
          <Trash2Icon className='size-3' />
        </MessageActionButton>
      ) : null}
      <MessageActionButton
        label='Copy message link'
        tooltip='Copy link'
        onClick={() => {
          const url = new URL(window.location.href)
          url.searchParams.set('message', props.item.id)
          void navigator.clipboard?.writeText(url.toString())
        }}
      >
        <LinkIcon className='size-3' />
      </MessageActionButton>
      {isUser && props.onRetryMessage ? (
        <MessageActionButton
          label='Retry message'
          tooltip='Retry message'
          onClick={() => props.onRetryMessage?.(displayText, attachmentNames)}
        >
          <RefreshCwIcon className='size-3' />
        </MessageActionButton>
      ) : null}
      {isUser && props.onEditMessage ? (
        <MessageActionButton
          label='Edit message'
          tooltip='Edit Message'
          onClick={() => props.onEditMessage?.(displayText, attachmentNames)}
        >
          <PencilIcon className='size-3' />
        </MessageActionButton>
      ) : null}
      {props.item.type === 'agentMessage' && props.onRegenerate ? (
        <MessageActionButton
          label='Regenerate response'
          tooltip='Regenerate'
          onClick={props.onRegenerate}
        >
          <RefreshCwIcon className='size-3' />
        </MessageActionButton>
      ) : null}
      {time ? (
        <span className='flex shrink-0 items-center gap-1 pl-2 text-[10px] text-muted-foreground'>
          <ClockIcon aria-hidden='true' className='size-3' />
          {time}
        </span>
      ) : null}
    </div>
  )
}
