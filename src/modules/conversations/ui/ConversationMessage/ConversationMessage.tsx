import { useMemo, useState } from 'react'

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
import { MessageText, ChatImage } from './MessageText/MessageText'
import {
  ConversationErrorText,
  ChatAttachment,
} from './ConversationMessageParts/ConversationMessageParts'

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
}) {
  const [copied, setCopied] = useState(false)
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
  const className = props.compact
    ? isUser
      ? 'ml-auto max-w-[85%] rounded-2xl bg-muted px-3 py-2 text-xs'
      : isError
        ? 'rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive'
        : 'text-xs leading-relaxed'
    : isError
      ? 'rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive'
      : 'rounded-md border p-3 text-xs'
  const time = props.item.createdAt
    ? new Date(props.item.createdAt).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''
  const messageBody = displayText ? (
    parsedError ? (
      <ConversationErrorText error={parsedError} />
    ) : (
      <MessageText
        text={displayText}
        featureId={props.featureId}
        agentId={props.agentId}
      />
    )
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
          ) : null}
          {!isUser && props.item.ctas?.length ? (
            <div className='mt-2 flex flex-col gap-1.5'>
              {props.item.ctas.map((cta) => (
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
          <div
            className={cn(
              'mt-1 flex items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
              isUser ? 'justify-end' : 'justify-start',
            )}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type='button'
                  aria-label='Copy message'
                  className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                  onClick={() => {
                    void navigator.clipboard?.writeText(displayText)
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 1200)
                  }}
                >
                  {copied ? (
                    <CheckIcon className='size-3' />
                  ) : (
                    <CopyIcon className='size-3' />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side='bottom'>
                {copied ? 'Copied' : 'Copy message'}
              </TooltipContent>
            </Tooltip>
            {displayText && typeof window !== 'undefined' ? (
              <NativeShareButton
                appearance='message-action'
                label='Share message'
                data={{ text: displayText, url: window.location.href }}
              />
            ) : null}
            {props.onDeleteMessage ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type='button'
                    aria-label='Delete message'
                    className='rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
                    onClick={() => props.onDeleteMessage?.(props.item.id)}
                  >
                    <Trash2Icon className='size-3' />
                  </button>
                </TooltipTrigger>
                <TooltipContent side='bottom'>Delete message</TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type='button'
                  aria-label='Copy message link'
                  className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                  onClick={() => {
                    const url = new URL(window.location.href)
                    url.searchParams.set('message', props.item.id)
                    void navigator.clipboard?.writeText(url.toString())
                  }}
                >
                  <LinkIcon className='size-3' />
                </button>
              </TooltipTrigger>
              <TooltipContent side='bottom'>Copy link</TooltipContent>
            </Tooltip>
            {isUser && props.onRetryMessage ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type='button'
                    aria-label='Retry message'
                    className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                    onClick={() => props.onRetryMessage?.(displayText, attachmentNames)}
                  >
                    <RefreshCwIcon className='size-3' />
                  </button>
                </TooltipTrigger>
                <TooltipContent side='bottom'>Retry message</TooltipContent>
              </Tooltip>
            ) : null}
            {isUser && props.onEditMessage ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type='button'
                    aria-label='Edit message'
                    className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                    onClick={() => props.onEditMessage?.(displayText, attachmentNames)}
                  >
                    <PencilIcon className='size-3' />
                  </button>
                </TooltipTrigger>
                <TooltipContent side='bottom'>Edit Message</TooltipContent>
              </Tooltip>
            ) : null}
            {props.item.type === 'agentMessage' && props.onRegenerate ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type='button'
                    aria-label='Regenerate response'
                    className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                    onClick={props.onRegenerate}
                  >
                    <RefreshCwIcon className='size-3' />
                  </button>
                </TooltipTrigger>
                <TooltipContent side='bottom'>Regenerate</TooltipContent>
              </Tooltip>
            ) : null}
            {time ? (
              <span className='flex shrink-0 items-center gap-1 pl-2 text-[10px] text-muted-foreground'>
                <ClockIcon aria-hidden='true' className='size-3' />
                {time}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </TooltipProvider>
  )
}
