import { FileTextIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import { EmptyState } from '../../../../../components/ui/Ui'
import { handleSearchNavigation } from '../../../../../utils/navigation/searchNavigation/searchNavigation'
import { type ContentReference } from '../studioApi'
import { StudioError } from '../StudioControls'
import type { GenerationTarget } from '../ContentGeneration'
import type { OpenStudioEntry } from '../OpportunityDetail/OpportunityDetail'
import { PostsBoard } from './PostsBoard'
import { PostsCalendar } from './PostsCalendar'
import { PostsTable } from './PostsTable'
import { PostsHomeNotices } from './PostsHomeNotices'
import { boardLimit, pageSize, usePostsData } from './usePostsData/usePostsData'
import { PostsHeader, PostsLoading, PostsToolbar } from './PostsHomeParts/PostsHomeParts'

export function PostsHome(props: {
  active: boolean
  projectId?: string
  onOpen: (reference: ContentReference) => void
  onCreate: () => void
  onOpenSettings: () => void
  onOpenOpportunities: () => void
  onGenerate: (target: GenerationTarget) => void
  onOpenGenerated: OpenStudioEntry
  onOpenFile?: (path: string) => void
}) {
  const {
    layout,
    changeLayout,
    filters,
    setFilters,
    offset,
    setOffset,
    moveError,
    board,
    calendar,
    ordered,
    loadsAll,
    list,
    chats,
    publishing,
    advancedFilters,
    hasListFilters,
    rows,
    events,
    onMove,
  } = usePostsData({ active: props.active, projectId: props.projectId })
  return (
    <div className='h-full overflow-auto' onKeyDown={handleSearchNavigation}>
      <div className='mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 @xl:p-6'>
        <PostsHeader
          canCreate={Boolean(props.projectId)}
          onOpenSettings={props.onOpenSettings}
          onOpenOpportunities={props.onOpenOpportunities}
          onCreate={props.onCreate}
        />
        <PostsHomeNotices
          active={props.active}
          projectId={props.projectId}
          onGenerate={props.onGenerate}
          onOpenGenerated={props.onOpenGenerated}
          onScheduled={() => void Promise.all([list.mutate(), publishing.mutate()])}
        />
        <PostsToolbar
          layout={layout}
          changeLayout={changeLayout}
          filters={filters}
          setFilters={setFilters}
          board={board}
          hasListFilters={hasListFilters}
          advancedFilters={advancedFilters}
        />
        <StudioError error={list.error ?? publishing.error ?? moveError} />
        {list.isLoading && !list.data && (
          <PostsLoading calendar={calendar} board={board} />
        )}
        {list.data && !rows.length ? (
          <EmptyState
            title='No posts found'
            icon={<FileTextIcon />}
            body={
              hasListFilters
                ? 'Adjust the filters to see more results.'
                : 'Create a post or start one from an opportunity.'
            }
          />
        ) : calendar ? (
          list.data && (
            <PostsCalendar
              events={events}
              destinationLabel={(id) =>
                publishing.data?.destinations.find((item) => item.id === id)?.label ??
                (id === 'portfolio' ? 'Portfolio' : id)
              }
              onOpen={props.onOpen}
            />
          )
        ) : board ? (
          list.data && (
            <PostsBoard
              rows={rows}
              chats={chats.data?.conversations ?? {}}
              onOpen={props.onOpen}
              onMove={onMove}
            />
          )
        ) : (
          list.data && (
            <PostsTable
              rows={rows}
              events={events}
              publishingOrder={ordered}
              chats={chats.data?.conversations ?? {}}
              onOpen={props.onOpen}
              onOpenFile={props.onOpenFile}
            />
          )
        )}
        {loadsAll && list.data?.nextOffset !== undefined && (
          <p className='text-xs text-muted-foreground'>
            The {calendar ? 'calendar' : board ? 'board' : 'table'} shows the {boardLimit}{' '}
            most recent posts. Use search or filters to find older ones.
          </p>
        )}
        {!loadsAll && (offset > 0 || list.data?.nextOffset !== undefined) && (
          <div className='flex gap-2'>
            <Button
              size='sm'
              variant='outline'
              disabled={!offset}
              onClick={() => setOffset(Math.max(offset - pageSize, 0))}
            >
              Previous
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={list.data?.nextOffset === undefined}
              onClick={() => setOffset(list.data?.nextOffset ?? 0)}
            >
              Next
            </Button>
          </div>
        )}
        {list.data?.diagnostics.map((item, index) => (
          <div key={index} className='text-xs text-muted-foreground'>
            {item.path ? item.path + ' · ' : ''}
            {item.message}
          </div>
        ))}
      </div>
    </div>
  )
}
