import { apiUrl } from '../../../../../utils/api/api/api'
import { ChatImage as SharedChatImage } from '../../ChatAttachment/ChatAttachment'
import { type ReactNode, useState, type MouseEvent, memo } from 'react'
import { useActiveWorkspaceId } from '../../../../workspace/lib/workspaceScope/workspaceScope'
import { useWorkspaces } from '../../../../workspace/lib/workspaceServers/workspaceServers'
import {
  type ChatFileLink,
  openChatFileLink,
  chatMarkdownUrlTransform,
  chatFileLink,
} from '../../../lib/chatFileLinks/chatFileLinks'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { remarkInlineCodeLinks } from '../../../lib/remarkInlineCodeLinks/remarkInlineCodeLinks'
import { openWorkspaceBrowser } from '../../../../workspace/lib/workspaceBrowser/workspaceBrowser'
import { usePhoneLayout } from '../../../../../utils/host/host/usePhoneLayout'
import { ChatFileDialog } from '../../ChatFileDialog/ChatFileDialog'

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

export function ChatImage(props: {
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
function FileLinkCode(props: {
  link: ChatFileLink
  onOpen: (link: ChatFileLink) => void
  children?: ReactNode
}) {
  const label = `Open ${props.link.path}${props.link.line ? `:${props.link.line}` : ''} in the browser panel`
  return (
    <button
      type='button'
      title={label}
      className='inline max-w-full cursor-pointer rounded align-baseline [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      onClick={() => props.onOpen(props.link)}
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
  // The phone layout has no Browser panel beside the chat, so files open in a modal.
  const phone = usePhoneLayout()
  const [dialogLink, setDialogLink] = useState<ChatFileLink | null>(null)
  const openFile = (link: ChatFileLink): void => {
    if (phone) setDialogLink(link)
    else openChatFileLink({ link })
  }
  return (
    <div className='chat-markdown min-w-0 max-w-full [overflow-wrap:anywhere]'>
      <Markdown
        remarkPlugins={[remarkGfm, remarkInlineCodeLinks]}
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
            if (link)
              return (
                <FileLinkCode link={link} onOpen={openFile}>
                  {children}
                </FileLinkCode>
              )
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
                    if (fileLink) openFile(fileLink)
                    return
                  }
                  if (fileLink) {
                    event.preventDefault()
                    openFile(fileLink)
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
      {phone ? (
        <ChatFileDialog link={dialogLink} onClose={() => setDialogLink(null)} />
      ) : null}
    </div>
  )
})
