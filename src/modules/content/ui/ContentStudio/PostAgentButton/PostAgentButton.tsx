import { useState } from 'react'
import useSWR from 'swr'
import { BotIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import { openConversation } from '@agent-center/modules/conversations/lib/openConversation/openConversation'
import { contentApi, type ContentReference } from '../studioApi'
import { startPostConversation } from '../utils/startPostConversation/startPostConversation'

type PostConversation = { conversation: { id: string } | null }

/**
 * Opens the post's Content Agent conversation in the agents rail, or starts
 * one there when the post has none yet.
 */
export function PostAgentButton(props: { reference: ContentReference; active: boolean }) {
  const { projectId, id } = props.reference
  const [starting, setStarting] = useState(false)
  const found = useSWR<PostConversation>(
    props.active ? ['post-conversation', projectId, id] : null,
    () => contentApi({ body: { operation: 'post.conversation', projectId, id } }),
    { revalidateOnFocus: false },
  )
  const conversationId = found.data?.conversation?.id
  const open = async () => {
    if (conversationId) return openConversation({ conversationId })
    setStarting(true)
    try {
      const started = await startPostConversation({ projectId, id })
      await found.mutate({ conversation: { id: started.conversationId } })
    } finally {
      setStarting(false)
    }
  }
  return (
    <Button
      size='sm'
      variant='outline'
      disabled={found.isLoading || starting}
      onClick={() => void open().catch(() => undefined)}
    >
      <BotIcon />
      {conversationId ? 'Open agent' : starting ? 'Starting…' : 'Start agent'}
    </Button>
  )
}
