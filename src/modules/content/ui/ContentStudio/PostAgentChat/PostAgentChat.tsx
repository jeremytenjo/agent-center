import { useState } from 'react'
import useSWR from 'swr'
import { BotIcon, PanelRightCloseIcon, PanelRightOpenIcon } from 'lucide-react'
import { AgentConversationPane } from '../../../../../components/AgentConversationPane/AgentConversationPane'
import { Button } from '../../../../../components/ui/button'
import { Skeleton } from '../../../../../components/ui/skeleton'
import { EmptyState } from '../../../../../components/ui/Ui'
import { apiPost } from '../../../../../utils/api'
import { contentApi, type ContentReference, type StudioEntry } from '../studioApi'
import { StudioError } from '../StudioControls'
import { postAgentKickoff } from './utils/postAgentKickoff/postAgentKickoff'

type PostConversation = { conversation: { id: string } | null }

const openKey = 'agent-center:content-studio:post-chat-open'

function storedOpen() {
  try {
    return window.localStorage.getItem(openKey) !== 'false'
  } catch {
    return true
  }
}

/**
 * The post's Content Agent chat, beside the editor. Each post has one
 * conversation; the server derives it from the post so it is found again later.
 */
export function PostAgentChat(props: {
  reference: ContentReference
  active: boolean
  canChat: boolean
}) {
  const { projectId, id } = props.reference
  const [open, setOpen] = useState(storedOpen)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<unknown>()
  const enabled = props.active && open && props.canChat
  const conversation = useSWR<PostConversation>(
    enabled ? ['post-conversation', projectId, id] : null,
    () => contentApi({ body: { operation: 'post.conversation', projectId, id } }),
    { revalidateOnFocus: false },
  )
  const toggle = (next: boolean) => {
    setOpen(next)
    try {
      window.localStorage.setItem(openKey, String(next))
    } catch {
      // Remembering the panel is optional.
    }
  }
  const start = async () => {
    if (starting) return
    setStarting(true)
    setStartError(undefined)
    try {
      const { entry } = await contentApi<{ entry: StudioEntry }>({
        body: { operation: 'load', projectId, id },
      })
      const created = await contentApi<PostConversation>({
        body: { operation: 'post.conversation', projectId, id, create: true },
      })
      const conversationId = created.conversation?.id
      if (!conversationId) throw new Error('Could not start the Content Agent chat.')
      await apiPost({
        path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/messages`,
        body: {
          message: postAgentKickoff({
            title: entry.metadata.title,
            type: entry.metadata.type,
            status: entry.metadata.status,
            featureId: entry.featureId,
            path: entry.path,
          }),
        },
      })
      await conversation.mutate(created, { revalidate: false })
    } catch (error) {
      setStartError(error)
    } finally {
      setStarting(false)
    }
  }
  if (!open)
    return (
      <div className='flex shrink-0 flex-col items-center border-l p-1.5'>
        <Button
          size='icon-sm'
          variant='ghost'
          onClick={() => toggle(true)}
          aria-label='Show Content Agent chat'
        >
          <PanelRightOpenIcon />
        </Button>
      </div>
    )
  const conversationId = conversation.data?.conversation?.id
  return (
    <aside
      aria-label='Content Agent chat'
      className='flex w-full max-w-md min-w-80 shrink-0 flex-col border-l'
    >
      <div className='flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2'>
        <h3 className='flex items-center gap-2 text-sm font-medium'>
          <BotIcon className='size-4 text-muted-foreground' />
          Content Agent
        </h3>
        <Button
          size='icon-sm'
          variant='ghost'
          onClick={() => toggle(false)}
          aria-label='Hide Content Agent chat'
        >
          <PanelRightCloseIcon />
        </Button>
      </div>
      <div className='flex min-h-0 flex-1 flex-col'>
        {!props.canChat ? (
          <p className='p-4 text-sm text-pretty text-muted-foreground'>
            Open this project in its own window to chat about its posts.
          </p>
        ) : conversationId ? (
          <AgentConversationPane key={conversationId} conversationId={conversationId} />
        ) : conversation.isLoading ? (
          <Skeleton className='m-3 h-24' aria-label='Loading the Content Agent chat' />
        ) : (
          <div className='flex flex-col gap-3 p-3'>
            <StudioError error={conversation.error ?? startError} />
            <EmptyState
              title='No chat yet'
              icon={<BotIcon />}
              body='The Content Agent reads and edits this post with you. It leaves the status and publishing to you.'
              action={
                <Button size='sm' onClick={() => void start()} disabled={starting}>
                  {starting ? 'Starting…' : 'Start chat'}
                </Button>
              }
            />
          </div>
        )}
      </div>
    </aside>
  )
}
