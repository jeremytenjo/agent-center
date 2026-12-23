import { useEffect, useState } from 'react'
import useSWR from 'swr'
import {
  BinocularsIcon,
  CalendarDaysIcon,
  FileTextIcon,
  KanbanSquareIcon,
  ListFilterIcon,
  PlusIcon,
  Settings2Icon,
  TableIcon,
} from 'lucide-react'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import { FieldGroup } from '../../../../../components/ui/field'
import { Skeleton } from '../../../../../components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../../components/ui/table'
import {
  PanelTabList,
  PanelTabTrigger,
} from '../../../../../components/ui/PanelTab/PanelTab'
import { Tabs } from '../../../../../components/ui/tabs'
import { EmptyState } from '../../../../../components/ui/Ui'
import { handleSearchNavigation } from '../../../../../utils/navigation/searchNavigation/searchNavigation'
import { contentApi, type ContentReference, type StudioList } from '../studioApi'
import { StudioError, StudioSelect, StudioText } from '../StudioControls'
import { StudioDraftRecovery } from '../StudioDraftRecovery/StudioDraftRecovery'
import type { GenerationTarget } from '../ContentGeneration'
import type { OpenStudioEntry } from '../OpportunityDetail/OpportunityDetail'
import { PostsBoard } from './PostsBoard'
import { PostsCalendar } from './PostsCalendar'
import {
  calendarEvents,
  portfolioCalendarJobs,
} from './utils/calendarEvents/calendarEvents'
import { publishingApi, type PublishingCatalog } from '../Publishing/publishingApi'
import { PostsTable } from './PostsTable'
import { PlannedSchedule } from './PlannedSchedule'
import type { PostChats } from './PostChatMarker'
import { postStatus, postStatuses } from './utils/postStatus/postStatus'
import { movePost } from './utils/movePost/movePost'

type PostsLayout = 'table' | 'board' | 'calendar'
const layouts: readonly PostsLayout[] = ['table', 'board', 'calendar']
const layoutKey = 'agent-center:content-studio:posts-layout'
const pageSize = 30
const boardLimit = 200
const initialFilters = {
  search: '',
  type: '',
  tag: '',
  context: '',
  featureId: '',
  status: 'all',
  sort: 'publishing',
}

function isLayout(value: string | null): value is PostsLayout {
  return layouts.includes(value as PostsLayout)
}

function storedLayout(): PostsLayout {
  try {
    const value = window.localStorage.getItem(layoutKey)
    return isLayout(value) ? value : 'table'
  } catch {
    return 'table'
  }
}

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
  const [layout, setLayout] = useState<PostsLayout>(storedLayout)
  const [filters, setFilters] = useState(initialFilters)
  const [searchFilters, setSearchFilters] = useState(initialFilters)
  const [offset, setOffset] = useState(0)
  const [moveError, setMoveError] = useState<unknown>()
  // The board and calendar show every post they can, in every status.
  const board = layout === 'board' || layout === 'calendar'
  const calendar = layout === 'calendar'
  // Scheduled dates come from the publishing queue, so the table orders by them
  // itself and loads the posts the way the board does.
  const ordered = !board && searchFilters.sort === 'publishing'
  const loadsAll = board || ordered
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchFilters(filters)
      setOffset(0)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [filters])
  const list = useSWR<StudioList>(
    props.active && props.projectId
      ? ['studio-list', props.projectId, layout, searchFilters, loadsAll ? 0 : offset]
      : null,
    () =>
      contentApi({
        body: {
          operation: 'list',
          projectId: props.projectId,
          filters: {
            category: 'posts',
            associatedFeatureId: searchFilters.featureId.trim() || undefined,
            search: searchFilters.search.trim() || undefined,
            tag: searchFilters.tag.trim() || undefined,
            type: searchFilters.type.trim() || undefined,
            context: searchFilters.context.trim() || undefined,
            // The board shows every status as a column; the calendar every post with a date.
            status:
              board || searchFilters.status === 'all' ? undefined : searchFilters.status,
            sort: searchFilters.sort === 'created' ? 'created' : 'updated',
            offset: loadsAll ? 0 : offset,
            limit: loadsAll ? boardLimit : pageSize,
          },
        },
      }),
    { revalidateOnFocus: false, keepPreviousData: true },
  )
  const ids = (list.data?.entries ?? []).flatMap((row) => (row.id ? [row.id] : []))
  const chats = useSWR<{ conversations: PostChats }>(
    props.active && props.projectId && ids.length
      ? ['post-conversations', props.projectId, ids.join(',')]
      : null,
    () =>
      contentApi({
        body: {
          operation: 'post.conversations',
          projectId: props.projectId,
          ids,
        },
      }),
    { refreshInterval: 10_000, revalidateOnFocus: false },
  )
  // Scheduled sends live in the publishing queue, not the post files.
  const publishing = useSWR<PublishingCatalog>(
    props.active && props.projectId && (calendar || !board)
      ? ['publishing-calendar', props.projectId]
      : null,
    () =>
      publishingApi({
        body: { operation: 'catalog', projectId: props.projectId },
      }),
    { refreshInterval: 10_000, revalidateOnFocus: false },
  )
  const changeLayout = (value: string) => {
    const next: PostsLayout = isLayout(value) ? value : 'table'
    setLayout(next)
    try {
      window.localStorage.setItem(layoutKey, next)
    } catch {
      // Remembering the layout is optional.
    }
  }
  const advancedFilters = [
    filters.type,
    filters.tag,
    filters.context,
    filters.featureId,
  ].filter(Boolean).length
  const hasListFilters = Boolean(
    advancedFilters ||
    filters.search ||
    (!board && filters.status !== initialFilters.status),
  )
  const rows = list.data?.entries ?? []
  const { events } = calendarEvents({
    rows,
    // With a search or filter on, only the posts it matched.
    jobs: [
      ...(publishing.data?.jobs ?? []),
      ...portfolioCalendarJobs({
        projectId: props.projectId ?? '',
        items: publishing.data?.portfolioSchedules ?? [],
      }).jobs,
    ].filter(
      (job) =>
        !hasListFilters ||
        rows.some((row) => row.projectId === job.projectId && row.id === job.contentId),
    ),
  })
  return (
    <div className='h-full overflow-auto' onKeyDown={handleSearchNavigation}>
      <div className='mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 @xl:p-6'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <h2 className='text-2xl font-semibold tracking-tight'>Content Studio</h2>
          <div className='flex flex-wrap gap-2'>
            <Button size='sm' variant='outline' onClick={props.onOpenSettings}>
              <Settings2Icon data-icon='inline-start' />
              Settings
            </Button>
            <Button size='sm' variant='outline' onClick={props.onOpenOpportunities}>
              <BinocularsIcon data-icon='inline-start' />
              Opportunities
            </Button>
            <Button size='sm' onClick={props.onCreate} disabled={!props.projectId}>
              <PlusIcon data-icon='inline-start' />
              Create post
            </Button>
          </div>
        </div>
        <StudioDraftRecovery
          active={props.active}
          projectId={props.projectId}
          onGenerate={props.onGenerate}
          onOpen={props.onOpenGenerated}
        />
        <PlannedSchedule
          active={props.active}
          projectId={props.projectId}
          onScheduled={() => void Promise.all([list.mutate(), publishing.mutate()])}
        />
        <Collapsible className='flex flex-col gap-3'>
          <div className='flex flex-wrap items-end gap-2'>
            <Tabs value={layout} onValueChange={changeLayout}>
              <PanelTabList animated aria-label='Posts layout'>
                <PanelTabTrigger value='table' className='px-2.5'>
                  <TableIcon data-icon='inline-start' />
                  Table
                </PanelTabTrigger>
                <PanelTabTrigger value='board' className='px-2.5'>
                  <KanbanSquareIcon data-icon='inline-start' />
                  Board
                </PanelTabTrigger>
                <PanelTabTrigger value='calendar' className='px-2.5'>
                  <CalendarDaysIcon data-icon='inline-start' />
                  Calendar
                </PanelTabTrigger>
              </PanelTabList>
            </Tabs>
            <div className='w-full @lg:w-64'>
              <StudioText
                search
                label='Search'
                placeholder='Search posts'
                value={filters.search}
                onChange={(search) => setFilters((previous) => ({ ...previous, search }))}
                hideLabel
              />
            </div>
            <div className='ml-auto flex flex-wrap items-end gap-2'>
              {hasListFilters && (
                <Button
                  variant='ghost'
                  size='sm'
                  onClick={() =>
                    setFilters((previous) => ({
                      ...initialFilters,
                      sort: previous.sort,
                    }))
                  }
                >
                  Clear filters
                </Button>
              )}
              {!board && (
                <div className='w-36'>
                  <StudioSelect
                    label='Status'
                    hideLabel
                    value={filters.status}
                    onChange={(status) =>
                      setFilters((previous) => ({ ...previous, status }))
                    }
                    options={[
                      { value: 'all', label: 'All statuses' },
                      ...postStatuses.map((value) => ({
                        value,
                        label: postStatus({ status: value }).label,
                      })),
                    ]}
                  />
                </div>
              )}
              <div className='w-40'>
                <StudioSelect
                  label='Sort'
                  hideLabel
                  value={filters.sort}
                  onChange={(sort) => setFilters((previous) => ({ ...previous, sort }))}
                  options={[
                    { value: 'publishing', label: 'Publishing order' },
                    { value: 'updated', label: 'Last updated' },
                    { value: 'created', label: 'Date created' },
                  ]}
                />
              </div>
              <CollapsibleTrigger asChild>
                <Button variant='outline' size='sm'>
                  <ListFilterIcon data-icon='inline-start' />
                  Filters
                  {advancedFilters > 0 && (
                    <Badge variant='secondary'>{advancedFilters}</Badge>
                  )}
                </Button>
              </CollapsibleTrigger>
            </div>
          </div>
          <CollapsibleContent>
            <FieldGroup className='grid max-w-3xl grid-cols-2 gap-3 rounded-xl border bg-card p-3 @xl:grid-cols-4'>
              {(
                [
                  { key: 'type', label: 'Type' },
                  { key: 'tag', label: 'Tag' },
                  { key: 'context', label: 'Context ID' },
                  { key: 'featureId', label: 'Feature ID' },
                ] as const
              ).map((item) => (
                <StudioText
                  key={item.key}
                  label={item.label}
                  value={filters[item.key]}
                  onChange={(value) =>
                    setFilters((previous) => ({
                      ...previous,
                      [item.key]: value,
                    }))
                  }
                />
              ))}
            </FieldGroup>
          </CollapsibleContent>
        </Collapsible>
        <StudioError error={list.error ?? publishing.error ?? moveError} />
        {list.isLoading &&
          !list.data &&
          (calendar ? (
            <Skeleton
              aria-label='Loading posts'
              className='h-[36rem] w-full rounded-xl'
            />
          ) : board ? (
            <div
              className='flex min-h-0 gap-3 overflow-x-auto pb-2'
              aria-label='Loading posts'
            >
              {postStatuses.map((status) => {
                const column = postStatus({ status })
                return (
                  <section
                    key={status}
                    className='flex w-64 shrink-0 flex-col gap-2 rounded-xl border bg-muted/30 p-2'
                  >
                    <header className='flex items-center justify-between gap-2 px-1 py-0.5'>
                      <span className='text-sm font-medium text-muted-foreground'>
                        {column.label}
                      </span>
                      <Skeleton className='h-3.5 w-5' />
                    </header>
                    {[0, 1].map((item) => (
                      <div
                        key={item}
                        className='flex flex-col gap-2 rounded-lg border bg-card p-2.5 shadow-xs'
                      >
                        <Skeleton className='h-4 w-4/5' />
                        <Skeleton className='h-3 w-1/2' />
                      </div>
                    ))}
                  </section>
                )
              })}
            </div>
          ) : (
            <div
              className='overflow-hidden rounded-xl border bg-card'
              aria-label='Loading posts'
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className='w-full'>Title</TableHead>
                    <TableHead className='pr-8'>Updated</TableHead>
                    <TableHead className='pr-8 whitespace-nowrap'>
                      Published / Scheduled
                    </TableHead>
                    <TableHead className='pr-4'>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[0, 1, 2, 3, 4].map((item) => (
                    <TableRow key={item}>
                      <TableCell>
                        <Skeleton className='h-4 w-64 max-w-full' />
                      </TableCell>
                      <TableCell className='pr-8'>
                        <Skeleton className='h-4 w-20' />
                      </TableCell>
                      <TableCell className='pr-8'>
                        <Skeleton className='h-4 w-20' />
                      </TableCell>
                      <TableCell className='pr-4'>
                        <Skeleton className='h-5 w-16 rounded-full' />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ))}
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
              onMove={async ({ row, status }) => {
                setMoveError(undefined)
                try {
                  await movePost({
                    projectId: row.projectId,
                    id: row.id,
                    status,
                  })
                } catch (error) {
                  setMoveError(error)
                } finally {
                  void list.mutate()
                }
              }}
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
