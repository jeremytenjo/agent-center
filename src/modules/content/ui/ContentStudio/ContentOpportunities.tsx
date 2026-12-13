import { useState } from 'react'
import useSWR from 'swr'
import {
  BinocularsIcon,
  CheckSquareIcon,
  EllipsisIcon,
  FilePlus2Icon,
  ListFilterIcon,
  PlusIcon,
  RefreshCwIcon,
  Settings2Icon,
} from 'lucide-react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Checkbox } from '../../../../components/ui/checkbox'
import { Button } from '../../../../components/ui/button'
import { Badge } from '../../../../components/ui/badge'
import { FieldGroup } from '../../../../components/ui/field'
import { Skeleton } from '../../../../components/ui/skeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import {
  generationFormats,
  opportunityStatus,
} from '../../../../schemas/contentGeneration.schema'
import type { Opportunity } from '../../core/content/discoverContentOpportunities/discoverContentOpportunities'
import { StudioError, StudioSelect, StudioText } from './StudioControls'
import { generationApi, type StudioProject } from './studioApi'
import type { GenerationTarget } from './ContentGeneration'

import {
  OpportunityDetail,
  opportunityTitle,
  type OpenStudioEntry,
} from './OpportunityDetail/OpportunityDetail'

export function ContentOpportunities(props: {
  active: boolean
  global: boolean
  projectId?: string
  currentProjectId?: string
  featureId?: string
  conversationId?: string
  projects: StudioProject[]
  onGenerate: (target: GenerationTarget) => void
  onOpen: OpenStudioEntry
  onOpenFile?: (path: string) => void
}) {
  const [status, setStatus] = useState('all')
  const [format, setFormat] = useState('all')
  const [feature, setFeature] = useState('')
  const [since, setSince] = useState('')
  const [until, setUntil] = useState('')
  const [offset, setOffset] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const [selecting, setSelecting] = useState(false)
  const [startFromContext, setStartFromContext] = useState<{
    category?: GenerationTarget['category']
  }>()
  const [contextProjectId, setContextProjectId] = useState('')
  const [stories, setStories] = useState<{ projectId: string; ids: string[] }>()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const projectId = props.projectId ?? props.currentProjectId
  const date = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)))
      return undefined
    return new Date(value + 'T00:00:00').toISOString()
  }
  const list = useSWR<{ opportunities: Opportunity[]; nextOffset?: number }>(
    props.active
      ? [
          'content-opportunities',
          props.global,
          props.projectId,
          props.featureId,
          props.conversationId,
          feature,
          status,
          format,
          since,
          until,
          offset,
        ]
      : null,
    () =>
      generationApi({
        body: {
          operation: 'opportunities',
          all: props.global,
          projectId: props.projectId,
          featureId: props.featureId ?? (feature.trim() || undefined),
          conversationId: props.conversationId,
          status: status === 'all' ? undefined : status,
          format: format === 'all' ? undefined : format,
          since: date(since),
          until: date(until),
          offset,
        },
      }),
    { refreshInterval: 30000 },
  )
  const policy = useSWR<{ policy: { mode: 'manual' | 'suggest' | 'prepare' } }>(
    props.active && projectId ? ['content-generation-policy', projectId] : null,
    () => generationApi({ body: { operation: 'policy.get', projectId } }),
  )
  const currentPolicy = policy.data?.policy
  const changePolicy = async (mode: string) => {
    try {
      await generationApi({
        body: { operation: 'policy.set', projectId, policy: { mode } },
      })
      await policy.mutate()
    } catch (failure) {
      setError(failure)
    }
  }
  const rows = list.data?.opportunities ?? []
  const item = rows.find((row) => row.id === selectedId) ?? rows[0]
  const advancedCount = [feature.trim(), since, until].filter(Boolean).length
  const hasFilters = Boolean(advancedCount || status !== 'all' || format !== 'all')
  const clearFilters = () => {
    setStatus('all')
    setFormat('all')
    setFeature('')
    setSince('')
    setUntil('')
    setOffset(0)
  }
  const changeStatus = async (next: string) => {
    if (!item) return
    setError(undefined)
    setBusy(true)
    try {
      await generationApi({
        body: {
          operation: 'opportunity.status',
          projectId: item.projectId,
          id: item.id,
          status: next,
        },
      })
      await list.mutate()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  const generateFromContext = (target: {
    projectId: string
    category?: GenerationTarget['category']
  }) => {
    props.onGenerate({
      projectId: target.projectId,
      category: target.category,
      sources: {
        featureIds: props.featureId ? [props.featureId] : [],
        conversationId: props.conversationId,
      },
    })
  }
  const manual = (category?: GenerationTarget['category']) => {
    if (projectId) {
      generateFromContext({ projectId, category })
    } else {
      setContextProjectId('')
      setStartFromContext({ category })
    }
  }
  const projectName = (id: string) =>
    props.projects.find((project) => project.projectId === id)?.name ?? id
  const toggleStory = (row: Opportunity) => {
    setStories((previous) => {
      if (previous?.ids.includes(row.id)) {
        const ids = previous.ids.filter((id) => id !== row.id)
        return ids.length ? { projectId: previous.projectId, ids } : undefined
      }
      if (previous && (previous.projectId !== row.projectId || previous.ids.length >= 8))
        return previous
      return { projectId: row.projectId, ids: [...(previous?.ids ?? []), row.id] }
    })
  }
  return (
    <div className='mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 @xl:px-6'>
      <Collapsible className='flex flex-col gap-2'>
        <div className='flex flex-wrap items-center gap-2'>
          <h2 className='mr-1 text-base font-semibold'>Opportunities</h2>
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
          <Button
            className='ms-auto'
            variant='outline'
            size='sm'
            onClick={() => manual()}
          >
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
              <DropdownMenuItem onSelect={() => manual('changelog')}>
                <FilePlus2Icon />
                Generate changelog
              </DropdownMenuItem>
              {currentPolicy && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setSettingsOpen(true)}>
                    <Settings2Icon />
                    Changelog policy
                  </DropdownMenuItem>
                </>
              )}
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
      <Dialog
        open={Boolean(startFromContext)}
        onOpenChange={(open) => {
          if (!open) setStartFromContext(undefined)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {startFromContext?.category === 'changelog'
                ? 'Generate changelog'
                : 'Start from context'}
            </DialogTitle>
            <DialogDescription>
              Choose the project whose development context you want to use.
            </DialogDescription>
          </DialogHeader>
          {props.projects.length ? (
            <StudioSelect
              label='Project'
              placeholder='Select a project'
              value={contextProjectId}
              onChange={setContextProjectId}
              options={props.projects.map((project) => ({
                value: project.projectId,
                label: project.name,
              }))}
            />
          ) : (
            <p className='text-sm text-muted-foreground'>
              There are no projects available.
            </p>
          )}
          <DialogFooter>
            <Button
              disabled={!contextProjectId}
              onClick={() => {
                if (!contextProjectId || !startFromContext) return
                setStartFromContext(undefined)
                generateFromContext({
                  projectId: contextProjectId,
                  category: startFromContext.category,
                })
              }}
            >
              Continue to draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Changelog policy</DialogTitle>
            <DialogDescription>
              {props.projects.find((project) => project.projectId === projectId)?.name ??
                'Current project'}
            </DialogDescription>
          </DialogHeader>
          {currentPolicy && (
            <StudioSelect
              label='After an approved merge'
              value={currentPolicy.mode}
              options={[
                { value: 'manual', label: 'Manual generation' },
                { value: 'suggest', label: 'Suggest a changelog' },
                ...(currentPolicy.mode === 'prepare'
                  ? [{ value: 'prepare', label: 'Prepare a private draft' }]
                  : []),
              ]}
              onChange={(mode) => {
                if (mode !== 'prepare') void changePolicy(mode)
              }}
            />
          )}
          <StudioError error={error ?? policy.error} />
        </DialogContent>
      </Dialog>
      <StudioError error={error ?? list.error ?? policy.error} />
      {list.isLoading && (
        <Skeleton className='h-64 rounded-xl' aria-label='Loading opportunities' />
      )}
      {list.data && rows.length === 0 && (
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
                disabled={list.isValidating}
                onClick={() => void list.mutate()}
              >
                Refresh discovery
              </Button>
            )
          }
        />
      )}
      {(rows.length > 0 || selecting) && (
        <div className='grid min-w-0 items-start gap-3 @3xl:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]'>
          <section
            className='min-w-0 overflow-hidden rounded-xl border bg-card'
            aria-label='Opportunity list'
          >
            <div className='flex min-h-11 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5'>
              {selecting ? (
                <p className='text-xs text-muted-foreground' role='status'>
                  {stories?.ids.length ?? 0} selected
                  {stories ? ' · ' + projectName(stories.projectId) : ''}
                </p>
              ) : (
                <p className='text-xs text-muted-foreground'>
                  {rows.length} {rows.length === 1 ? 'opportunity' : 'opportunities'}
                  {offset || list.data?.nextOffset !== undefined ? ' on this page' : ''}
                </p>
              )}
              <Button
                variant='ghost'
                size='xs'
                aria-pressed={selecting}
                onClick={() => {
                  setSelecting(!selecting)
                  setStories(undefined)
                }}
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
                  disabled={!stories || stories.ids.length < 2}
                  onClick={() => {
                    if (stories)
                      props.onGenerate({
                        projectId: stories.projectId,
                        sources: { opportunityIds: stories.ids },
                      })
                  }}
                >
                  Generate combined draft
                </Button>
              </div>
            )}
            <ul className='max-h-[min(42vh,24rem)] divide-y overflow-y-auto @3xl:max-h-none'>
              {rows.map((row) => {
                const selected = item?.id === row.id
                const checked = stories?.ids.includes(row.id) ?? false
                const source =
                  row.brief?.source ??
                  (row.conversation ? 'Conversation' : 'Development activity')
                const title = opportunityTitle({ item: row })
                const secondary = [
                  source,
                  props.global ? projectName(row.projectId) : undefined,
                  new Date(row.updatedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  }),
                ]
                  .filter(Boolean)
                  .join(' · ')
                return (
                  <li key={row.id} className='flex items-center' data-selected={selected}>
                    {selecting && (
                      <Checkbox
                        className='ms-3 shrink-0'
                        aria-label={'Select ' + title}
                        checked={checked}
                        disabled={
                          !checked &&
                          Boolean(
                            stories &&
                            (stories.projectId !== row.projectId ||
                              stories.ids.length >= 8),
                          )
                        }
                        onCheckedChange={() => toggleStory(row)}
                      />
                    )}
                    <Button
                      variant={selected ? 'secondary' : 'ghost'}
                      className='m-1 h-auto min-w-0 flex-1 justify-start rounded-md px-2.5 py-2 text-left whitespace-normal'
                      onClick={() => setSelectedId(row.id)}
                      aria-pressed={selected}
                    >
                      <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                        <span className='font-medium wrap-anywhere'>{title}</span>
                        <span className='line-clamp-2 text-xs font-normal wrap-anywhere text-muted-foreground'>
                          {row.brief?.summary ?? row.angle}
                        </span>
                        <span className='text-xs font-normal text-muted-foreground'>
                          {secondary}
                        </span>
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
              })}
            </ul>
          </section>
          {item && (
            <OpportunityDetail
              key={item.id}
              item={item}
              projectName={props.global ? projectName(item.projectId) : undefined}
              busy={busy}
              onChangeStatus={(next) => void changeStatus(next)}
              onGenerate={
                selecting
                  ? undefined
                  : () =>
                      props.onGenerate({
                        projectId: item.projectId,
                        sources: { opportunityIds: [item.id] },
                      })
              }
              onOpen={props.onOpen}
              onOpenSource={
                item.projectId === props.currentProjectId ? props.onOpenFile : undefined
              }
            />
          )}
        </div>
      )}
      {(offset > 0 || list.data?.nextOffset !== undefined) && (
        <div className='flex gap-2'>
          <Button
            size='sm'
            variant='outline'
            disabled={!offset}
            onClick={() => setOffset(Math.max(0, offset - 30))}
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
    </div>
  )
}
