import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { FieldGroup } from '../ui/field'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Skeleton } from '../ui/skeleton'
import {
  generationFormats,
  opportunityStatus,
  type GenerationFact,
} from '../../schemas/contentGeneration.schema'
import type { Opportunity } from '../../core/content/discoverContentOpportunities/discoverContentOpportunities'
import {
  StudioEmpty,
  StudioError,
  StudioSection,
  StudioSelect,
  StudioText,
} from './StudioControls'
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
  const [selected, setSelected] = useState<Opportunity>()
  const [stories, setStories] = useState<{ projectId: string; ids: string[] }>()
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
  const item = selected && list.data?.opportunities.find((row) => row.id === selected.id)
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
    <div className='flex flex-col gap-3 p-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h2 className='font-medium'>Opportunities</h2>
        <div className='flex flex-wrap gap-2'>
          <Button size='sm' variant='outline' onClick={() => void list.mutate()}>
            Refresh discovery
          </Button>
          <Button
            size='sm'
            variant='outline'
            disabled={!projectId}
            onClick={() => manual('changelog')}
          >
            Generate changelog
          </Button>
          <Button size='sm' disabled={!projectId} onClick={() => manual()}>
            Generate from context
          </Button>
        </div>
      </div>
      <FieldGroup className='grid grid-cols-2 gap-2 @xl:grid-cols-5'>
        <StudioSelect
          label='Opportunity status'
          value={status}
          onChange={(value) => {
            setStatus(value)
            setOffset(0)
          }}
          options={[
            { value: 'all', label: 'All statuses' },
            ...opportunityStatus.options.map((value) => ({ value, label: value })),
          ]}
        />
        <StudioSelect
          label='Suggested format'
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
      {policy.data && (
        <div className='w-72 max-w-full'>
          <StudioSelect
            label='Changelog policy'
            value={policy.data.policy.mode}
            options={[
              { value: 'manual', label: 'Manual generation' },
              { value: 'suggest', label: 'Suggest after approved merge' },
              ...(policy.data.policy.mode === 'prepare'
                ? [{ value: 'prepare', label: 'Prepare drafts after approved merge' }]
                : []),
            ]}
            onChange={(mode) => {
              if (mode !== 'prepare') void changePolicy(mode)
            }}
          />
        </div>
      )}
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
      {list.isLoading && <Skeleton className='h-28' aria-label='Loading opportunities' />}
      {list.data?.opportunities.length === 0 && (
        <StudioEmpty
          title='No matching opportunities'
          description='Try another filter, or generate from development context.'
        />
      )}
      <div className='grid min-w-0 gap-2 @xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'>
        <div className='flex min-w-0 flex-col gap-2'>
          {list.data?.opportunities.map((row) => (
            <Button
              key={row.id}
              size='sm'
              variant={item?.id === row.id ? 'secondary' : 'outline'}
              className='h-auto justify-between gap-2 py-2 text-left whitespace-normal'
              onClick={() => setSelected(row)}
              aria-pressed={item?.id === row.id}
            >
              <span className='min-w-0 flex-1'>
                <span className='block break-words'>{row.title}</span>
                <span className='block text-xs text-muted-foreground'>
                  {props.projects.find((project) => project.projectId === row.projectId)
                    ?.name ?? row.projectId}{' '}
                  · {row.featureId ?? 'Project'} ·{' '}
                  {new Date(row.updatedAt).toLocaleDateString()}
                </span>
              </span>
              <Badge variant='outline'>{row.status}</Badge>
            </Button>
          ))}
        </div>
        {item && (
          <Card size='sm'>
            <CardHeader>
              <CardTitle>{item.title}</CardTitle>
              <CardDescription>{item.angle}</CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-2'>
              <ul className='list-disc pl-4'>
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
              <p className='text-xs text-muted-foreground'>
                {item.recordIds.length}{' '}
                {item.recordIds.length === 1 ? 'knowledge record' : 'knowledge records'} ·{' '}
                {item.milestones.length}{' '}
                {item.milestones.length === 1 ? 'milestone' : 'milestones'}
              </p>
              <StudioSection title='Supporting evidence' lazy>
                <OpportunityEvidence item={item} />
              </StudioSection>
              <OpportunityLinks item={item} onOpen={props.onOpen} />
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
              <StudioSelect
                label='Update opportunity status'
                value={item.status}
                disabled={busy}
                options={opportunityStatus.options
                  .filter((value) => value !== 'converted' || item.status === value)
                  .map((value) => ({ value, label: value }))}
                onChange={(value) => {
                  if (value !== 'converted') void changeStatus(value)
                }}
              />
            </CardContent>
          </Card>
        )}
      </div>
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
