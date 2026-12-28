import { EmptyState } from '../../../../../components/ui/Ui'
import {
  BinocularsIcon,
  CheckSquareIcon,
  EllipsisIcon,
  ListFilterIcon,
  PlusIcon,
  RefreshCwIcon,
} from 'lucide-react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../../components/ui/dropdown-menu'
import { Checkbox } from '../../../../../components/ui/checkbox'
import { BackTitleButton } from '../../../../../components/ui/BackTitleButton/BackTitleButton'
import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from '../../../../../components/ui/card'
import { Badge } from '../../../../../components/ui/badge'
import { FieldGroup } from '../../../../../components/ui/field'
import { Skeleton } from '../../../../../components/ui/skeleton'
import {
  generationFormats,
  opportunityStatus,
} from '../../../../../schemas/contentGeneration.schema'
import type { Opportunity } from '../../../core/content/discoverContentOpportunities/opportunityStore/opportunityStore'
import { StudioSelect, StudioText } from '../StudioControls'
import { opportunityTitle } from '../OpportunityDetail/OpportunityDetail'
import type { useOpportunityList } from '../useOpportunityList/useOpportunityList'

export function OpportunityFilters(props: {
  model: ReturnType<typeof useOpportunityList>
  featureId?: string
  onBack?: () => void
  onManual: () => void
}) {
  const {
    status,
    setStatus,
    format,
    setFormat,
    feature,
    setFeature,
    since,
    setSince,
    until,
    setUntil,
    setOffset,
    list,
    advancedCount,
    hasFilters,
    clearFilters,
  } = props.model
  return (
    <Collapsible className='flex flex-col gap-2'>
      <div className='flex flex-wrap items-center gap-2'>
        {props.onBack ? (
          <BackTitleButton
            heading='h2'
            backLabel='Back to posts'
            title='Opportunities'
            titleClassName='text-base font-semibold'
            className='mr-1'
            onBack={props.onBack}
          />
        ) : (
          <h2 className='mr-1 text-base font-semibold'>Opportunities</h2>
        )}
        <div className='w-32'>
          <StudioSelect
            label='Opportunity status'
            hideLabel
            value={status}
            onChange={(value) => {
              setStatus(value)
              setOffset(0)
            }}
            options={[
              { value: 'all', label: 'All statuses' },
              ...opportunityStatus.options.map((value) => ({
                value,
                label: value[0].toUpperCase() + value.slice(1),
              })),
            ]}
          />
        </div>
        <div className='w-40'>
          <StudioSelect
            label='Suggested format'
            hideLabel
            value={format}
            onChange={(value) => {
              setFormat(value)
              setOffset(0)
            }}
            options={[
              { value: 'all', label: 'All formats' },
              ...generationFormats.map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
        <CollapsibleTrigger asChild>
          <Button variant='outline' size='sm'>
            <ListFilterIcon data-icon='inline-start' />
            Filters
            {advancedCount > 0 && <Badge variant='secondary'>{advancedCount}</Badge>}
          </Button>
        </CollapsibleTrigger>
        {hasFilters && (
          <Button variant='ghost' size='sm' onClick={clearFilters}>
            Clear filters
          </Button>
        )}
        <Button className='ms-auto' variant='outline' size='sm' onClick={props.onManual}>
          <PlusIcon data-icon='inline-start' />
          Start from context
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant='outline' size='icon-sm' aria-label='Opportunity actions'>
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end'>
            <DropdownMenuItem onSelect={() => void list.mutate()}>
              <RefreshCwIcon />
              Refresh discovery
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CollapsibleContent>
        <FieldGroup className='grid max-w-3xl grid-cols-1 gap-3 rounded-xl border bg-card p-3 @xl:grid-cols-3'>
          {!props.featureId && (
            <StudioText
              label='Feature ID'
              value={feature}
              onChange={(value) => {
                setFeature(value)
                setOffset(0)
              }}
            />
          )}
          <StudioText
            label='Updated on or after'
            placeholder='YYYY-MM-DD'
            value={since}
            onChange={(value) => {
              setSince(value)
              setOffset(0)
            }}
          />
          <StudioText
            label='Updated before'
            placeholder='YYYY-MM-DD'
            value={until}
            onChange={(value) => {
              setUntil(value)
              setOffset(0)
            }}
          />
        </FieldGroup>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function OpportunitiesSkeleton() {
  return (
    <div
      className='grid min-w-0 items-start gap-3 @3xl:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]'
      aria-label='Loading opportunities'
    >
      <section className='min-w-0 overflow-hidden rounded-xl border bg-card'>
        <div className='flex min-h-11 items-center justify-between gap-2 border-b px-3 py-1.5'>
          <Skeleton className='h-4 w-24' />
          <Skeleton className='h-7 w-28 rounded-md' />
        </div>
        <div className='divide-y'>
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className='flex flex-col gap-2 px-3 py-3'>
              <Skeleton className='h-4 w-4/5' />
              <Skeleton className='h-3.5 w-full' />
              <Skeleton className='h-3 w-2/3' />
            </div>
          ))}
        </div>
      </section>
      <Card className='min-w-0'>
        <CardHeader className='gap-2'>
          <div className='flex items-center gap-2'>
            <Skeleton className='h-5 w-24 rounded-full' />
            <Skeleton className='h-4 w-20' />
          </div>
          <Skeleton className='h-6 w-3/4' />
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-5/6' />
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <div className='flex flex-col gap-1.5'>
            <Skeleton className='h-4 w-24' />
            <Skeleton className='h-4 w-full' />
            <Skeleton className='h-4 w-4/5' />
          </div>
          <div className='flex flex-col gap-2'>
            <Skeleton className='h-4 w-36' />
            <div className='flex flex-col gap-1.5 border-s-2 border-border ps-3'>
              <Skeleton className='h-4 w-full' />
              <Skeleton className='h-3 w-40' />
            </div>
          </div>
        </CardContent>
        <CardFooter className='flex flex-wrap items-center justify-between gap-2'>
          <Skeleton className='h-8 w-32 rounded-md' />
          <Skeleton className='h-8 w-32 rounded-md' />
        </CardFooter>
      </Card>
    </div>
  )
}

export function OpportunityListHeader(props: {
  selecting: boolean
  selectedCount: number
  summary: string
  canGenerate: boolean
  onToggleSelecting: () => void
  onGenerateCombined: () => void
}) {
  const { selecting } = props
  return (
    <>
      <div className='flex min-h-11 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5'>
        {selecting ? (
          <p className='text-xs text-muted-foreground' role='status'>
            {props.selectedCount} selected
          </p>
        ) : (
          <p className='text-xs text-muted-foreground'>{props.summary}</p>
        )}
        <Button
          variant='ghost'
          size='xs'
          aria-pressed={selecting}
          onClick={props.onToggleSelecting}
        >
          <CheckSquareIcon data-icon='inline-start' />
          {selecting ? 'Cancel selection' : 'Select multiple'}
        </Button>
      </div>
      {selecting && (
        <div className='flex flex-col gap-2 border-b p-2.5'>
          <p className='text-xs text-muted-foreground'>
            Choose 2 to 8 opportunities from the same project.
          </p>
          <Button
            size='sm'
            className='self-start'
            disabled={!props.canGenerate}
            onClick={props.onGenerateCombined}
          >
            Generate combined draft
          </Button>
        </div>
      )}
    </>
  )
}

export function OpportunityRow(props: {
  row: Opportunity
  selected: boolean
  selecting: boolean
  checked: boolean
  checkDisabled: boolean
  onToggle: () => void
  onSelect: () => void
}) {
  const { row, selected, selecting, checked } = props
  const source =
    row.brief?.source ?? (row.conversation ? 'Conversation' : 'Development activity')
  const title = opportunityTitle({ item: row })
  const secondary = [
    source,
    new Date(row.updatedAt).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <li className='flex items-center' data-selected={selected}>
      {selecting && (
        <Checkbox
          className='ms-3 shrink-0'
          aria-label={'Select ' + title}
          checked={checked}
          disabled={props.checkDisabled}
          onCheckedChange={props.onToggle}
        />
      )}
      <Button
        variant={selected ? 'secondary' : 'ghost'}
        className='m-1 h-auto min-w-0 flex-1 justify-start rounded-md px-2.5 py-2 text-left whitespace-normal'
        onClick={props.onSelect}
        aria-pressed={selected}
      >
        <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <span className='font-medium wrap-anywhere'>{title}</span>
          <span className='line-clamp-2 text-xs font-normal wrap-anywhere text-muted-foreground'>
            {row.brief?.summary ?? row.angle}
          </span>
          <span className='text-xs font-normal text-muted-foreground'>{secondary}</span>
        </span>
        {row.status !== 'suggested' ? (
          <Badge variant='outline' className='capitalize'>
            {row.status}
          </Badge>
        ) : (
          (row.brief?.topicOnly || (!row.brief && row.conversation)) && (
            <Badge variant='outline'>Topic</Badge>
          )
        )}
      </Button>
    </li>
  )
}

export function OpportunitiesEmpty(props: {
  hasFilters: boolean
  refreshing: boolean
  onRefresh: () => void
}) {
  const { hasFilters } = props
  return (
    <EmptyState
      icon={<BinocularsIcon />}
      title={hasFilters ? 'No matching opportunities' : 'No opportunities yet'}
      body={
        hasFilters
          ? 'Adjust the filters to see more results.'
          : 'Stories appear here when discovery finds enough development evidence to support them.'
      }
      action={
        hasFilters ? undefined : (
          <Button
            size='sm'
            variant='outline'
            disabled={props.refreshing}
            onClick={props.onRefresh}
          >
            Refresh discovery
          </Button>
        )
      }
    />
  )
}

export function OpportunityPager(props: {
  offset: number
  nextOffset?: number
  setOffset: (offset: number) => void
}) {
  const { offset } = props
  if (!(offset > 0 || props.nextOffset !== undefined)) return null
  return (
    <div className='flex gap-2'>
      <Button
        size='sm'
        variant='outline'
        disabled={!offset}
        onClick={() => props.setOffset(Math.max(0, offset - 30))}
      >
        Previous
      </Button>
      <Button
        size='sm'
        variant='outline'
        disabled={props.nextOffset === undefined}
        onClick={() => props.setOffset(props.nextOffset ?? 0)}
      >
        Next
      </Button>
    </div>
  )
}
