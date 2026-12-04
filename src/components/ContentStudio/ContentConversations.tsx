import { useState } from 'react'
import useSWR from 'swr'
import { MessagesSquareIcon } from 'lucide-react'
import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table'
import { Badge, EmptyState, type Tone } from '../ui/Ui'
import type {
  ConversationOutcome,
  TrackedConversation,
} from '../../core/content/discoverContentOpportunities/discoverContentOpportunities'
import { StudioError } from './StudioControls'
import { generationApi, type StudioProject } from './studioApi'

const outcomes: Record<ConversationOutcome, { label: string; tone: Tone }> = {
  opportunity: { label: 'Opportunity', tone: 'good' },
  'small-change': { label: 'Small change', tone: 'neutral' },
  stale: { label: 'Older than 30 days', tone: 'neutral' },
  'no-reply': { label: 'No agent reply', tone: 'neutral' },
  untitled: { label: 'No title', tone: 'neutral' },
}

export function ContentConversations(props: {
  active: boolean
  projectId?: string
  currentProjectId?: string
  projects: StudioProject[]
}) {
  const [offset, setOffset] = useState(0)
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
  return (
    <div className='mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 @xl:p-6'>
      <header className='flex flex-col gap-1'>
        <h2 className='text-2xl font-semibold tracking-tight'>Conversations</h2>
        <p className='text-sm text-pretty text-muted-foreground'>
          Agent conversations tracked for {projectName ?? 'this project'}. Recent ones
          with substantial changes become opportunities.
        </p>
      </header>
      <StudioError error={list.error} />
      {list.isLoading && (
        <Skeleton className='h-64 rounded-xl' aria-label='Loading conversations' />
      )}
      {list.data && rows.length === 0 && (
        <EmptyState
          icon={<MessagesSquareIcon />}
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
