import { useState } from 'react'
import useSWR from 'swr'
import { LightbulbIcon, MessageCircleMoreIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../components/ui/table'
import { Badge, EmptyState, type Tone } from '../../../../components/ui/Ui'
import type { ConversationOutcome } from '../../core/content/discoverContentOpportunities/opportunitySignals/opportunitySignals'
import type { TrackedConversation } from '../../core/content/discoverContentOpportunities/conversationOpportunities/conversationOpportunities'
import { StudioError } from './StudioControls'
import { generationApi, type StudioProject } from './studioApi'
import { apiPost } from '../../../../utils/api/api/api'
import { encodeAttachments } from '../../../conversations/core/chatAttachments/chatAttachments'
import { openAgentRail } from '../../../conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { writeAgentConversationParam } from '../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { CONTENT_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'

const outcomes: Record<ConversationOutcome, { label: string; tone: Tone }> = {
  opportunity: { label: 'Opportunity', tone: 'good' },
  'small-change': { label: 'Small change', tone: 'neutral' },
  stale: { label: 'Older than 30 days', tone: 'neutral' },
  'no-reply': { label: 'No agent reply', tone: 'neutral' },
  untitled: { label: 'No title', tone: 'neutral' },
}

/** The first message a Content Agent receives for one tracked conversation. */
export function contentAgentKickoff(props: {
  title: string
  sourceLabel: string
  messages: number
}): string {
  return [
    `Let's find content ideas in my development conversation "${props.title}" (${props.sourceLabel}, ${props.messages} ${props.messages === 1 ? 'message' : 'messages'}). The conversation is attached as conversation.md.`,
    '',
    'Read it, and look at the repository if that helps, then propose 3 to 5 content ideas I could publish about this work. For each idea give a working title, the angle and why an audience would care, the best format (X post, LinkedIn post, article, development update, or tutorial), and the moments in the conversation that back it up.',
    '',
    'Flag anything that needs verification or should not be shared publicly. Then ask me which idea to develop so we can work on it together.',
  ].join('\n')
}

async function exploreConversation(props: {
  projectId: string
  conversation: TrackedConversation
}): Promise<{ conversationId: string }> {
  const brief = await generationApi<{
    title: string
    sourceLabel: string
    messages: number
    markdown: string
  }>({
    body: {
      operation: 'conversation.brief',
      projectId: props.projectId,
      conversationId: props.conversation.conversationId,
      featureId: props.conversation.featureId,
    },
  })
  const title = `Content ideas: ${brief.title}`
  const { conversation } = await apiPost<{ conversation: { id: string } }>({
    path: '/api/agent-conversations',
    body: {
      typeId: CONTENT_AGENT_TYPE_ID,
      title: title.length > 120 ? title.slice(0, 119).trimEnd() + '…' : title,
    },
  })
  const { attachments } = await encodeAttachments({
    files: [new File([brief.markdown], 'conversation.md', { type: 'text/markdown' })],
  })
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(conversation.id)}/messages`,
    body: { message: contentAgentKickoff(brief), attachments },
  })
  return { conversationId: conversation.id }
}

export function ContentConversations(props: {
  active: boolean
  projectId?: string
  currentProjectId?: string
  projects: StudioProject[]
}) {
  const [offset, setOffset] = useState(0)
  const [exploring, setExploring] = useState<string>()
  const [exploreError, setExploreError] = useState<unknown>()
  const projectId = props.projectId ?? props.currentProjectId
  const list = useSWR<{ conversations: TrackedConversation[]; nextOffset?: number }>(
    props.active && projectId ? ['content-conversations', projectId, offset] : null,
    () => generationApi({ body: { operation: 'conversations', projectId, offset } }),
    { refreshInterval: 30000, keepPreviousData: true },
  )
  const projectName = props.projects.find(
    (project) => project.projectId === projectId,
  )?.name
  const rows = list.data?.conversations ?? []
  // Agent conversations belong to the project this window serves.
  const canExplore = Boolean(projectId) && projectId === props.currentProjectId
  const explore = async (row: TrackedConversation) => {
    if (!projectId || exploring) return
    setExploring(row.conversationId)
    setExploreError(undefined)
    try {
      const { conversationId } = await exploreConversation({
        projectId,
        conversation: row,
      })
      writeAgentConversationParam({ conversationId })
      openAgentRail()
    } catch (error) {
      setExploreError(error)
    } finally {
      setExploring(undefined)
    }
  }
  return (
    <div className='mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 @xl:p-6'>
      <header className='flex flex-col gap-1'>
        <h2 className='text-2xl font-semibold tracking-tight'>Conversations</h2>
        <p className='text-sm text-pretty text-muted-foreground'>
          Agent conversations tracked for {projectName ?? 'this project'}. Recent ones
          with substantial changes become opportunities.
        </p>
      </header>
      <StudioError error={list.error ?? exploreError} />
      {list.isLoading && (
        <div
          className='overflow-hidden rounded-xl border bg-card'
          aria-label='Loading conversations'
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Source</TableHead>
                <TableHead className='text-right'>Messages</TableHead>
                <TableHead>Last activity</TableHead>
                <TableHead>Discovery</TableHead>
                <TableHead>
                  <span className='sr-only'>Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[0, 1, 2, 3, 4].map((item) => (
                <TableRow key={item}>
                  <TableCell className='max-w-md'>
                    <div className='flex flex-col gap-1.5'>
                      <Skeleton className='h-4 w-56 max-w-full' />
                      <Skeleton className='h-3 w-28' />
                    </div>
                  </TableCell>
                  <TableCell>
                    <Skeleton className='h-4 w-24' />
                  </TableCell>
                  <TableCell className='text-right'>
                    <Skeleton className='ml-auto h-4 w-8' />
                  </TableCell>
                  <TableCell>
                    <Skeleton className='h-4 w-20' />
                  </TableCell>
                  <TableCell>
                    <Skeleton className='h-5 w-20 rounded-full' />
                  </TableCell>
                  <TableCell className='text-right'>
                    <Skeleton className='ml-auto h-8 w-20 rounded-md' />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {list.data && rows.length === 0 && (
        <EmptyState
          icon={<MessageCircleMoreIcon />}
          title='No tracked conversations'
          body='Agent Center chats and sessions from connected agents such as Claude Code, Codex and DeepSeek appear here once their activity is recorded.'
        />
      )}
      {rows.length > 0 && (
        <div className='overflow-hidden rounded-xl border bg-card'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Source</TableHead>
                <TableHead className='text-right'>Messages</TableHead>
                <TableHead>Last activity</TableHead>
                <TableHead>Discovery</TableHead>
                <TableHead>
                  <span className='sr-only'>Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const outcome = outcomes[row.outcome]
                return (
                  <TableRow key={(row.featureId ?? '') + ':' + row.conversationId}>
                    <TableCell className='max-w-md whitespace-normal'>
                      <span className={row.title ? undefined : 'text-muted-foreground'}>
                        {row.title ?? 'Untitled conversation'}
                      </span>
                      {row.featureId && (
                        <span className='block text-xs text-muted-foreground'>
                          {row.featureId}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className='text-muted-foreground'>
                      {row.sourceLabel}
                    </TableCell>
                    <TableCell className='text-right tabular-nums'>
                      {row.messages}
                    </TableCell>
                    <TableCell className='text-muted-foreground'>
                      {new Date(row.lastActivityAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell>
                      <Badge tone={outcome.tone}>
                        {row.opportunity && row.opportunity.status !== 'suggested'
                          ? row.opportunity.status[0]!.toUpperCase() +
                            row.opportunity.status.slice(1)
                          : outcome.label}
                      </Badge>
                    </TableCell>
                    <TableCell className='text-right'>
                      <Button
                        size='sm'
                        variant='outline'
                        disabled={!canExplore || !row.title || Boolean(exploring)}
                        title={
                          canExplore
                            ? 'Start a Content Agent chat with this conversation'
                            : 'Open this project to explore its conversations'
                        }
                        aria-label={`Explore ${row.title ?? 'conversation'}`}
                        onClick={() => void explore(row)}
                      >
                        <LightbulbIcon data-icon='inline-start' />
                        {exploring === row.conversationId ? 'Starting…' : 'Explore'}
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {(offset > 0 || list.data?.nextOffset !== undefined) && (
        <div className='flex gap-2'>
          <Button
            size='sm'
            variant='outline'
            disabled={!offset}
            onClick={() => setOffset(Math.max(offset - 30, 0))}
          >
            Previous
          </Button>
          <Button
            size='sm'
            variant='outline'
            disabled={list.data?.nextOffset === undefined}
            onClick={() => list.data?.nextOffset && setOffset(list.data.nextOffset)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  )
}
