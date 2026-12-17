import { useState } from 'react'
import { SendIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../../../../../components/ui/tooltip'
import { apiPost } from '../../../../../utils/api'
import { publishingApi, type PublishingCatalog } from '../Publishing/publishingApi'
import type { ContentReference } from '../studioApi'
import { startPostConversation } from '../utils/startPostConversation/startPostConversation'

function buildPublishMessage(props: {
  title: string
  path: string
  accounts: PublishingCatalog['accounts']
}): { message: string } {
  const connected = [
    ...new Map(props.accounts.map((item) => [item.id, item])).values(),
  ].filter((item) => item.connected)
  const social = connected.filter((item) => item.mode !== 'local')
  const portfolio = connected.find((item) => item.mode === 'local' && item.path)
  const accountLines = social.map((item) => {
    const handle = item.username ? '@' + item.username : item.displayName
    const url = item.profileUrl ? ` (${item.profileUrl})` : ''
    return `- ${item.destination}: ${handle}${url}`
  })
  const lines = [
    `Publish the post "${props.title}" (${props.path})${social.length || !portfolio ? ' using computer use' : ''}.`,
    '',
    ...(accountLines.length
      ? [
          'Connected social accounts:',
          ...accountLines,
          '',
          'Before posting on each platform, verify the signed-in browser account matches the username above. Attach any colocated media referenced in the post.',
        ]
      : portfolio
        ? []
        : [
            'Verify the signed-in browser account before posting and attach any colocated media referenced in the post.',
          ]),
    ...(portfolio
      ? [
          ...(accountLines.length ? [''] : []),
          `Also publish it to the portfolio website ${portfolio.profileUrl ?? portfolio.displayName}, whose repository is at ${portfolio.path}.`,
          "Read that repository's publishing.json, its AGENTS.md and the content docs they point to, then add the post there in the format, location and frontmatter they require, with its media. Run the repository's content validation, then commit and push to the branch publishing.json names so the site deploys. Once it is live, add the page URL to this post.",
        ]
      : []),
    '',
    'Once the post is published (whether you post it or the user confirms they posted it), update `status: published` in the post\'s front matter.',
  ]
  return { message: lines.join('\n') }
}

/**
 * Sends a message to the post's Content Agent telling it to publish the post,
 * opening the agent's chat in the agents rail.
 */
export function PostPublishButton(props: {
  reference: ContentReference
  title: string
  path: string
  dirty: boolean
  disabled: boolean
  onError?: (error: unknown) => void
}) {
  const [sending, setSending] = useState(false)

  const publish = async () => {
    if (sending || props.disabled || props.dirty) return
    setSending(true)
    try {
      const [{ conversationId }, catalog] = await Promise.all([
        startPostConversation({
          projectId: props.reference.projectId,
          id: props.reference.id,
        }),
        publishingApi<PublishingCatalog>({
          body: { operation: 'catalog', all: true },
        }).catch(() => undefined),
      ])
      const { message } = buildPublishMessage({
        title: props.title,
        path: props.path,
        accounts: catalog?.accounts ?? [],
      })
      await apiPost({
        path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/messages`,
        body: { message },
      })
    } catch (failure) {
      props.onError?.(failure)
    } finally {
      setSending(false)
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size='sm'
          variant='outline'
          disabled={props.disabled || props.dirty || sending}
          onClick={() => void publish()}
        >
          <SendIcon />
          {sending ? 'Sending…' : 'Publish'}
        </Button>
      </TooltipTrigger>
      <TooltipContent side='bottom'>
        {props.dirty
          ? 'Save your edits before publishing'
          : 'Ask the post agent to publish this post'}
      </TooltipContent>
    </Tooltip>
  )
}
