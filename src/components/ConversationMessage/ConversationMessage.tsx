import { memo, useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  CheckIcon,
  ClockIcon,
  CopyIcon,
  LinkIcon,
  PencilIcon,
  RefreshCwIcon,
  Trash2Icon,
} from 'lucide-react'
import {
  ChatAttachment as SharedChatAttachment,
  ChatImage as SharedChatImage,
} from '../ChatAttachment/ChatAttachment'
import { QueuedAttachments } from '../QueuedAttachments/QueuedAttachments'
import { NativeShareButton } from '../NativeShareButton/NativeShareButton'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip'
import type { AgentConversationCta } from '../../schemas/agentType.schema'
import type { ConversationItem } from '../../hooks/useConversation'
import type { OptimisticChatMessage } from '../../hooks/useOptimisticMessages/useOptimisticMessages'
import { cn } from '../../lib/utils'
import { apiUrl } from '../../utils/api'
import { openWorkspaceBrowser } from '../../lib/workspaceBrowser/workspaceBrowser'
import {
  chatFileLink,
  chatMarkdownUrlTransform,
  openChatFileLink,
  type ChatFileLink,
} from '../../lib/chatFileLinks/chatFileLinks'
import { useWorkspaces } from '../../lib/workspaceServers'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import { HandoffMessageCard } from './HandoffMessageCard/HandoffMessageCard'
import {
  featureChatAttachmentToken,
  featureChatAttachmentUrl,
  parseFeatureChatAttachments,
} from '../../lib/featureChatAttachments/featureChatAttachments'
import {
  parseConversationError,
  type ConversationError,
} from '../../lib/parseConversationError/parseConversationError'

export const conversationItemText = (item: ConversationItem): string =>
  typeof item.text === 'string'
    ? item.text
    : (item.content ?? [])
        .filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .join('\n')

export const conversationItemImage = (item: ConversationItem): string | null => {
  if (item.type === 'imageView') return item.path ?? null
  if (item.type === 'imageGeneration')
    return (
      item.savedPath ??
      item.path ??
      item.result?.path ??
      item.result?.url ??
      item.url ??
      null
    )
  const imagePart = (item.content ?? []).find(
    (part) => part.type === 'image' || part.type === 'localImage',
  )
  return imagePart?.url ?? imagePart?.path ?? item.url ?? item.path ?? null
}

const imageSource = (src: string, featureId: string, agentId: string | null): string => {
  const value = src.trim()
  if (/^(https?:|data:|blob:)/i.test(value)) return value
  const path = value.startsWith('file://')
    ? decodeURIComponent(value.slice('file://'.length))
    : value
  if (!featureId || !agentId) return path
  return apiUrl(
    `/api/features/${encodeURIComponent(featureId)}/chat-agents/${encodeURIComponent(agentId)}/image?path=${encodeURIComponent(path)}`,
  )
}

function ChatImage(props: {
  src: string
  alt?: string
  featureId: string
  agentId: string | null
  thumbnail?: boolean
}) {
  return (
    <SharedChatImage
      src={imageSource(props.src, props.featureId, props.agentId)}
      alt={props.alt}
      thumbnail={props.thumbnail}
    />
  )
}

function reactNodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(reactNodeText).join('')
  if (node && typeof node === 'object' && 'props' in node)
    return reactNodeText((node as { props?: { children?: ReactNode } }).props?.children)
  return ''
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const text = reactNodeText(children).replace(/\n$/, '')
  const lines = text.split('\n')
  return (
    <div className='group/code relative my-2'>
      <div className='absolute right-2 top-2 z-10 opacity-0 transition-opacity group-hover/code:opacity-100 focus-within:opacity-100'>
        <button
          type='button'
          aria-label='Copy code'
          title='Copy code'
          className='rounded-md border border-border bg-popover px-2 py-1 text-[10px] text-muted-foreground shadow-sm hover:text-foreground'
          onClick={() => {
            void navigator.clipboard?.writeText(text)
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1200)
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className='max-w-full overflow-hidden rounded-lg bg-background/60 p-3 text-xs'>
        <code>
          {lines.map((line, index) => (
            <span key={index} className='flex min-w-0'>
              <span className='w-6 shrink-0 pr-3 text-right text-muted-foreground/50 select-none'>
                {index + 1}
              </span>
              <span className='min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]'>
                {line || ' '}
              </span>
            </span>
          ))}
        </code>
      </pre>
    </div>
  )
}

const isPlainClick = (event: MouseEvent<HTMLElement>): boolean =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey

/** The active workspace folder and known workspace roots for resolving file references. */
function useFileLinkRoots(): { root?: string; roots: string[] } {
  const workspaceId = useActiveWorkspaceId()
  // Roots change only when a worktree is added; no need to poll dev servers.
  const { data } = useWorkspaces({ live: false })
  // A server without workspaces (or a partial response) has none to resolve against.
  const workspaces = data?.workspaces ?? []
  const root = workspaces.find((workspace) =>
    workspaceId === 'main' ? workspace.main : workspace.id === workspaceId,
  )?.path
  const roots = workspaces.map((workspace) => workspace.path).filter(Boolean)
  return { root, roots }
}

/**
 * A button is always laid out as one box, and `.chat-markdown p` sets
 * `overflow-wrap: break-word`, which never shrinks a box below its longest
 * word. `anywhere` lets a long path wrap inside the button instead of widening
 * the thread into a horizontal scroll.
 */
function FileLinkCode(props: { link: ChatFileLink; children?: ReactNode }) {
  const label = `Open ${props.link.path}${props.link.line ? `:${props.link.line}` : ''} in the browser panel`
  return (
    <button
      type='button'
      title={label}
      className='inline max-w-full cursor-pointer rounded align-baseline [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      onClick={() => openChatFileLink({ link: props.link })}
    >
      <code className='underline decoration-muted-foreground/50 underline-offset-2 transition-colors hover:bg-foreground/15 hover:decoration-foreground'>
        {props.children}
      </code>
    </button>
  )
}

/**
 * One message's Markdown. Memoized on its text: parsing is the costly part of
 * a thread, and the thread re-renders on every composer keystroke and poll.
 */
export const MessageText = memo(function MessageText(props: {
  text: string
  featureId: string
  agentId: string | null
}) {
  const { root, roots } = useFileLinkRoots()
  return (
    <div className='chat-markdown min-w-0 max-w-full [overflow-wrap:anywhere]'>
      <Markdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) =>
          chatMarkdownUrlTransform({ url, fallback: defaultUrlTransform }).url
        }
        components={{
          img: ({ src, alt }) => (
            <ChatImage
              src={typeof src === 'string' ? src : ''}
              alt={alt}
              featureId={props.featureId}
              agentId={props.agentId}
            />
          ),
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          code: ({ children, className }) => {
            // Inline code that names a project file opens it in the Browser
            // panel. Fenced blocks end with a newline and stay plain.
            const text = reactNodeText(children)
            const link =
              !className && !text.includes('\n')
                ? chatFileLink({ value: text, root, roots })
                : null
            if (link) return <FileLinkCode link={link}>{children}</FileLinkCode>
            return <code className={className}>{children}</code>
          },
          a: ({ href, children }) => {
            const fileLink =
              href && !/^https?:/i.test(href)
                ? chatFileLink({ value: href, root, roots, markdownLink: true })
                : null
            const isFileUrl = Boolean(href && /^file:\/\//i.test(href))
            return (
              <a
                href={href}
                target={fileLink || isFileUrl ? undefined : '_blank'}
                rel={fileLink || isFileUrl ? undefined : 'noopener noreferrer'}
                title={
                  fileLink
                    ? `Open ${fileLink.path}${fileLink.line ? `:${fileLink.line}` : ''} in the browser panel`
                    : undefined
                }
                onClick={(event) => {
                  // Web links and project file links open in the workspace
                  // Browser panel; modified clicks and other schemes keep the
                  // default behaviour.
                  if (!href || isFileUrl) {
                    event.preventDefault()
                    if (fileLink) openChatFileLink({ link: fileLink })
                    return
                  }
                  if (fileLink) {
                    event.preventDefault()
                    openChatFileLink({ link: fileLink })
                    return
                  }
                  if (!/^https?:/i.test(href) || !isPlainClick(event)) return
                  if (openWorkspaceBrowser({ url: href }).handled) event.preventDefault()
                }}
              >
                {children}
              </a>
            )
          },
        }}
      >
        {props.text}
      </Markdown>
    </div>
  )
})

function ConversationErrorText(props: { error: ConversationError }) {
  const meta = [
    props.error.status
      ? /^\d+$/.test(props.error.status)
        ? `HTTP ${props.error.status}`
        : props.error.status
      : '',
    props.error.type ?? '',
    props.error.code ?? '',
  ].filter(Boolean)
  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <p className='text-xs leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]'>
        {props.error.message}
      </p>
      {meta.length ? (
        <p className='font-mono text-[10px] opacity-70'>{meta.join(' · ')}</p>
      ) : null}
      <details>
        <summary className='w-fit cursor-pointer text-[10px] opacity-70 underline-offset-2 hover:underline'>
          Show raw response
        </summary>
        <pre className='mt-1 max-h-64 overflow-auto rounded-md border border-destructive/20 bg-background/50 p-2 font-mono text-[10px] whitespace-pre-wrap break-words text-muted-foreground'>
          {props.error.details}
        </pre>
      </details>
    </div>
  )
}

function ChatAttachment(props: { featureId: string; name: string; thumbnail?: boolean }) {
  const resolved = featureChatAttachmentUrl({
    featureId: props.featureId,
    token: props.name,
  })
  return (
    <SharedChatAttachment
      src={resolved.url}
      name={resolved.name}
      thumbnail={props.thumbnail}
    />
  )
}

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

/**
 * A user message still in flight. It uses the same bubble, timestamp, and hover
 * actions as a recorded message, plus the failure reason and a retry action.
 */
export function OptimisticConversationMessage(props: {
  message: OptimisticChatMessage
  compact: boolean
  onRetry: (message: OptimisticChatMessage) => void
  onDelete: (id: string) => void
  /** Why Resend cannot run right now; omitted when it can. */
  resendBlockedReason?: string | null
}) {
  const [copied, setCopied] = useState(false)
  const { message } = props
  const className = props.compact
    ? message.failed
      ? 'ml-auto max-w-[85%] rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive'
      : 'ml-auto max-w-[85%] rounded-2xl bg-muted px-3 py-2 text-xs'
    : message.failed
      ? 'rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive'
      : 'rounded-md border p-3 text-xs'
  const time = message.createdAt
    ? new Date(message.createdAt).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''
  return (
    <TooltipProvider delayDuration={250}>
      <div id={`message-${message.id}`} className='group ml-auto flex w-full flex-col'>
        <div className={cn('flex flex-col', className)}>
          <span className='sr-only'>You: </span>
          {props.compact ? null : (
            <div className='mb-1 text-xs font-medium text-muted-foreground'>You</div>
          )}
          <p className='whitespace-pre-wrap break-words [overflow-wrap:anywhere]'>
            {message.text}
          </p>
          {message.files?.length ? (
            <div className='mt-1.5'>
              <QueuedAttachments files={message.files} />
            </div>
          ) : message.attachments?.length ? (
            <p className='mt-1 text-[11px] opacity-70'>
              {message.attachments.join(', ')}
            </p>
          ) : null}
          {message.failed ? (
            <div className='mt-1 flex items-center gap-2 text-[11px]'>
              <span>Not sent: {message.failed}</span>
              <button
                type='button'
                className='underline underline-offset-2'
                onClick={() => props.onRetry(message)}
              >
                Retry
              </button>
            </div>
          ) : null}
        </div>
        <div className='mt-1 flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100'>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type='button'
                aria-label='Copy message'
                className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                onClick={() => {
                  void navigator.clipboard?.writeText(message.text)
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
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button gets no pointer events, so the wrapper keeps the tooltip. */}
              <span className='inline-flex'>
                <button
                  type='button'
                  aria-label='Resend message'
                  disabled={Boolean(props.resendBlockedReason)}
                  className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50'
                  onClick={() => props.onRetry(message)}
                >
                  <RefreshCwIcon className='size-3' />
                </button>
              </span>
            </TooltipTrigger>
            <TooltipContent side='bottom'>
              {props.resendBlockedReason ?? 'Resend message'}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type='button'
                aria-label='Delete message'
                className='rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
                onClick={() => props.onDelete(message.id)}
              >
                <Trash2Icon className='size-3' />
              </button>
            </TooltipTrigger>
            <TooltipContent side='bottom'>Delete message</TooltipContent>
          </Tooltip>
          {time ? (
            <span className='flex shrink-0 items-center gap-1 pl-2 text-[10px] text-muted-foreground'>
              <ClockIcon aria-hidden='true' className='size-3' />
              {time}
            </span>
          ) : null}
        </div>
      </div>
    </TooltipProvider>
  )
}
