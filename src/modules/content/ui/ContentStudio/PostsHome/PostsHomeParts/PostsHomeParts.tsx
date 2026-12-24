import type { Dispatch, SetStateAction } from 'react'
import {
  BinocularsIcon,
  CalendarDaysIcon,
  KanbanSquareIcon,
  ListFilterIcon,
  PlusIcon,
  Settings2Icon,
  TableIcon,
} from 'lucide-react'
import { Badge } from '../../../../../../components/ui/badge'
import { Button } from '../../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../../components/ui/collapsible'
import { FieldGroup } from '../../../../../../components/ui/field'
import { Skeleton } from '../../../../../../components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../../../components/ui/table'
import {
  PanelTabList,
  PanelTabTrigger,
} from '../../../../../../components/ui/PanelTab/PanelTab'
import { Tabs } from '../../../../../../components/ui/tabs'
import { StudioSelect, StudioText } from '../../StudioControls'
import { postStatus, postStatuses } from '../utils/postStatus/postStatus'
import {
  initialFilters,
  type PostsFilters,
  type PostsLayout,
} from '../usePostsData/usePostsData'

export function PostsToolbar(props: {
  layout: PostsLayout
  changeLayout: (value: string) => void
  filters: PostsFilters
  setFilters: Dispatch<SetStateAction<PostsFilters>>
  board: boolean
  hasListFilters: boolean
  advancedFilters: number
}) {
  const {
    layout,
    changeLayout,
    filters,
    setFilters,
    board,
    hasListFilters,
    advancedFilters,
  } = props
  return (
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
                onChange={(status) => setFilters((previous) => ({ ...previous, status }))}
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
  )
}

export function PostsLoading(props: { calendar: boolean; board: boolean }) {
  const { calendar, board } = props
  return calendar ? (
    <Skeleton aria-label='Loading posts' className='h-[36rem] w-full rounded-xl' />
  ) : board ? (
    <div className='flex min-h-0 gap-3 overflow-x-auto pb-2' aria-label='Loading posts'>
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
    <div className='overflow-hidden rounded-xl border bg-card' aria-label='Loading posts'>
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
  )
}

export function PostsHeader(props: {
  canCreate: boolean
  onOpenSettings: () => void
  onOpenOpportunities: () => void
  onCreate: () => void
}) {
  return (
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
        <Button size='sm' onClick={props.onCreate} disabled={!props.canCreate}>
          <PlusIcon data-icon='inline-start' />
          Create post
        </Button>
      </div>
    </div>
  )
}
