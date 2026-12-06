import { useState } from 'react'
import useSWR from 'swr'
import {
  BinocularsIcon,
  ChevronRightIcon,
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
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Separator } from '../../../../components/ui/separator'
import { Button } from '../../../../components/ui/button'
import { Badge } from '../../../../components/ui/badge'
import { FieldGroup } from '../../../../components/ui/field'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import { Skeleton } from '../../../../components/ui/skeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import {
  generationFormats,
  opportunityStatus,
  type GenerationFact,
} from '../../../../schemas/contentGeneration.schema'
import type { Opportunity } from '../../core/content/discoverContentOpportunities/discoverContentOpportunities'
import { StudioError, StudioSection, StudioSelect, StudioText } from './StudioControls'
import { generationApi, type StudioProject } from './studioApi'
import type { GenerationTarget } from './ContentGeneration'

function OpportunityLinks(props: {
  item: Opportunity
  onOpen: (result: {
    projectId: string
    id: string
    category: 'posts' | 'changelog'
  }) => void
}) {
  const related = useSWR<{
    entries: {
      id: string
      title: string
      category: 'posts' | 'changelog'
      status: string
    }[]
  }>(['opportunity-related', props.item.projectId, props.item.id], () =>
    generationApi({
      body: {
        operation: 'opportunity.related',
        projectId: props.item.projectId,
        id: props.item.id,
      },
    }),
  )
  return (
    <div className='flex flex-col gap-2'>
      <StudioError error={related.error} />
      {related.data?.entries.map((entry) => (
        <Button
          key={entry.id}
          size='sm'
          variant='link'
          className='h-auto self-start whitespace-normal'
          onClick={() =>
            props.onOpen({
              projectId: props.item.projectId,
              id: entry.id,
              category: entry.category,
            })
          }
        >
          {entry.title} · {entry.status}
        </Button>
      ))}
    </div>
  )
}

function OpportunityEvidence(props: { item: Opportunity }) {
  const report = useSWR<{ facts: GenerationFact[]; limitations: string[] }>(
    ['opportunity-evidence', props.item.projectId, props.item.id, props.item.fingerprint],
    () =>
      generationApi({
        body: {
          operation: 'opportunity.evidence',
          projectId: props.item.projectId,
          id: props.item.id,
        },
      }),
  )
  return (
    <div className='flex flex-col gap-2'>
      <StudioError error={report.error} />
      {report.isLoading && (
        <Skeleton className='h-20' aria-label='Loading opportunity evidence' />
      )}
      {report.data?.limitations.map((text) => (
        <p key={text} className='text-muted-foreground'>
          {text}
        </p>
      ))}
      {report.data?.facts.map((fact) => (
        <div key={fact.id} className='flex flex-col gap-1 border-b pb-2'>
          <span className='text-xs text-muted-foreground'>
            {fact.provenance}
            {fact.completeness ? ' · ' + fact.completeness : ''}
          </span>
          <p className='whitespace-pre-wrap break-words'>{fact.text}</p>
        </div>
      ))}
    </div>
  )
}

export function ContentOpportunities(props: {
  active: boolean
  global: boolean
  projectId?: string
  currentProjectId?: string
  featureId?: string
  conversationId?: string
  projects: StudioProject[]
  onGenerate: (target: GenerationTarget) => void
  onOpen: (result: {
    projectId: string
    id: string
    category: 'posts' | 'changelog'
  }) => void
}) {
  const [status, setStatus] = useState('all')
  const [format, setFormat] = useState('all')
  const [feature, setFeature] = useState('')
  const [since, setSince] = useState('')
  const [until, setUntil] = useState('')
  const [offset, setOffset] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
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
  const pending = useSWR<{ drafts: { id: string; title: string }[] }>(
    props.active && projectId ? ['generation-pending', projectId] : null,
    () => generationApi({ body: { operation: 'generation.pending', projectId } }),
    { refreshInterval: 15000 },
  )
  const recovery = useSWR<{
    edits: { id: string; title: string; category: 'posts' | 'changelog' }[]
  }>(props.active && projectId ? ['generation-recovery-list', projectId] : null, () =>
    generationApi({ body: { operation: 'recovery.list', projectId } }),
  )
  const policy = useSWR<{ policy: { mode: 'manual' | 'suggest' | 'prepare' } }>(
    props.active && projectId ? ['content-generation-policy', projectId] : null,
    () => generationApi({ body: { operation: 'policy.get', projectId } }),
  )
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
  const manual = (category?: GenerationTarget['category']) => {
    if (projectId)
      props.onGenerate({
        projectId,
        category,
        sources: {
          featureIds: props.featureId ? [props.featureId] : [],
          conversationId: props.conversationId,
        },
      })
  }
  return (
    <div className='mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 @xl:p-6'>
      <header className='flex flex-wrap items-center justify-between gap-3'>
        <div className='flex flex-col gap-1'>
          <h2 className='text-2xl font-semibold tracking-tight'>Opportunities</h2>
          <p className='text-sm text-muted-foreground'>
            Find stories worth sharing from your development activity.
          </p>
        </div>
        <div className='flex items-center gap-2'>
          <Button size='sm' disabled={!projectId} onClick={() => manual()}>
            <PlusIcon data-icon='inline-start' />
            Generate from context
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
              <DropdownMenuItem
                disabled={!projectId}
                onSelect={() => manual('changelog')}
              >
                <FilePlus2Icon />
                Generate changelog
              </DropdownMenuItem>
              {policy.data && (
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
      </header>
      <Collapsible className='flex flex-col gap-3'>
        <div className='flex flex-wrap items-center gap-2'>
          <div className='w-36'>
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
          <div className='w-44'>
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
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Changelog policy</DialogTitle>
            <DialogDescription>
              {props.projects.find((project) => project.projectId === projectId)?.name ??
                'Current project'}
            </DialogDescription>
          </DialogHeader>
          {policy.data && (
            <StudioSelect
              label='After an approved merge'
              value={policy.data.policy.mode}
              options={[
                { value: 'manual', label: 'Manual generation' },
                { value: 'suggest', label: 'Suggest a changelog' },
                ...(policy.data.policy.mode === 'prepare'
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
      <StudioError
        error={error ?? list.error ?? pending.error ?? policy.error ?? recovery.error}
      />
      {pending.data?.drafts.length ? (
        <div className='flex flex-wrap items-center gap-2'>
          <h3 className='text-xs font-medium'>Private drafts</h3>
          {pending.data.drafts.map((draft) => (
            <Button
              key={draft.id}
              size='xs'
              variant='outline'
              onClick={() => {
                if (projectId)
                  props.onGenerate({ projectId, sources: {}, draftId: draft.id })
              }}
            >
              {draft.title}
            </Button>
          ))}
        </div>
      ) : null}
      {recovery.data?.edits.length ? (
        <div className='flex flex-wrap items-center gap-2'>
          <h3 className='text-xs font-medium'>Recover unsaved edits</h3>
          {recovery.data.edits.map((entry) => (
            <Button
              key={entry.id}
              size='xs'
              variant='outline'
              onClick={() => {
                if (projectId)
                  props.onOpen({ projectId, id: entry.id, category: entry.category })
              }}
            >
              {entry.title}
            </Button>
          ))}
        </div>
      ) : null}
      {stories?.ids.length ? (
        <div className='flex items-center gap-2'>
          <Button
            size='sm'
            onClick={() =>
              props.onGenerate({
                projectId: stories.projectId,
                sources: { opportunityIds: stories.ids },
              })
            }
          >
            Generate from {stories.ids.length} selected
          </Button>
          <Button size='sm' variant='ghost' onClick={() => setStories(undefined)}>
            Clear selection
          </Button>
        </div>
      ) : null}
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
      {rows.length > 0 && (
        <div className='grid min-w-0 items-start gap-4 @3xl:grid-cols-[minmax(16rem,2fr)_minmax(0,3fr)]'>
          <div className='flex max-h-64 min-w-0 flex-col overflow-auto rounded-xl border bg-card p-1 @3xl:max-h-none'>
            {rows.map((row) => (
              <Button
                key={row.id}
                variant={item?.id === row.id ? 'secondary' : 'ghost'}
                className='h-auto min-h-14 shrink-0 justify-between gap-2 px-3 py-2.5 text-left whitespace-normal'
                onClick={() => setSelectedId(row.id)}
                aria-pressed={item?.id === row.id}
              >
                <span className='flex min-w-0 flex-1 flex-col gap-1'>
                  <span className='wrap-break-word font-medium'>{row.title}</span>
                  <span className='truncate text-xs font-normal text-muted-foreground'>
                    {[
                      ...(props.global
                        ? [
                            props.projects.find(
                              (project) => project.projectId === row.projectId,
                            )?.name ?? row.projectId,
                          ]
                        : []),
                      ...(row.featureId ? [row.featureId] : []),
                      new Date(row.updatedAt).toLocaleDateString(),
                    ].join(' · ')}
                  </span>
                </span>
                {row.status !== 'suggested' && (
                  <Badge variant='outline' className='capitalize'>
                    {row.status}
                  </Badge>
                )}
                <ChevronRightIcon data-icon='inline-end' />
              </Button>
            ))}
          </div>
          {item && (
            <Card key={item.id}>
              <CardHeader>
                <div>
                  <Badge variant='outline' className='capitalize'>
                    {item.status}
                  </Badge>
                </div>
                <CardTitle>{item.title}</CardTitle>
                <CardDescription>{item.angle}</CardDescription>
              </CardHeader>
              <CardContent className='flex flex-col gap-3'>
                <ul className='list-disc pl-4 text-muted-foreground'>
                  {item.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
                {item.limitations.map((text) => (
                  <p key={text} className='text-xs text-muted-foreground'>
                    {text}
                  </p>
                ))}
                <div className='flex flex-wrap gap-1'>
                  {item.formats.map((value) => (
                    <Badge key={value} variant='secondary'>
                      {generationFormats.find(([id]) => id === value)?.[1] ?? value}
                    </Badge>
                  ))}
                </div>
                {!item.conversation && (
                  <p className='text-xs text-muted-foreground'>
                    {item.recordIds.length}{' '}
                    {item.recordIds.length === 1
                      ? 'knowledge record'
                      : 'knowledge records'}{' '}
                    · {item.milestones.length}{' '}
                    {item.milestones.length === 1 ? 'milestone' : 'milestones'}
                  </p>
                )}
                <Separator />
                <StudioSection title='Supporting evidence' lazy>
                  <OpportunityEvidence item={item} />
                </StudioSection>
                <OpportunityLinks item={item} onOpen={props.onOpen} />
              </CardContent>
              <CardFooter className='flex flex-wrap items-end justify-between gap-3'>
                <div className='flex flex-wrap gap-2'>
                  <Button
                    size='sm'
                    onClick={() =>
                      props.onGenerate({
                        projectId: item.projectId,
                        sources: { opportunityIds: [item.id] },
                      })
                    }
                  >
                    Generate draft
                  </Button>
                  <Button
                    size='sm'
                    variant='outline'
                    disabled={
                      stories?.ids.length === 8 ||
                      stories?.ids.includes(item.id) ||
                      Boolean(stories && stories.projectId !== item.projectId)
                    }
                    onClick={() =>
                      setStories({
                        projectId: item.projectId,
                        ids: [...(stories?.ids ?? []), item.id],
                      })
                    }
                  >
                    Select for combined draft
                  </Button>
                </div>
                <div className='w-36'>
                  <StudioSelect
                    label='Update opportunity status'
                    hideLabel
                    value={item.status}
                    disabled={busy}
                    options={opportunityStatus.options
                      .filter((value) => value !== 'converted' || item.status === value)
                      .map((value) => ({
                        value,
                        label: value[0].toUpperCase() + value.slice(1),
                      }))}
                    onChange={(value) => {
                      if (value !== 'converted') void changeStatus(value)
                    }}
                  />
                </div>
              </CardFooter>
            </Card>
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
