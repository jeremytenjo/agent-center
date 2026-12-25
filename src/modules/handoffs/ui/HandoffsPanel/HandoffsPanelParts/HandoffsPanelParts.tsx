import { ArrowRightLeftIcon } from 'lucide-react'

import type {
  HandoffFilter,
  HandoffSummary,
} from '../../../../../schemas/handoffView.schema'
import { cn } from 'cn'
import { EmptyState } from '../../../../../components/ui/Ui'
import { Button } from '../../../../../components/ui/button'
import { ErrorMessage } from '../../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../components/ui/select'
import { Skeleton } from '../../../../../components/ui/skeleton'
import {
  PanelTabList,
  PanelTabTrigger,
} from '../../../../../components/ui/PanelTab/PanelTab'
import { Tabs } from '../../../../../components/ui/tabs'
import type { useHandoffOverviewPages } from '../../../lib/useHandoffOverviewPages/useHandoffOverviewPages'
import { HandoffDetail } from '../HandoffDetail/HandoffDetail'
import type { HandoffsPanelState } from '../utils/handoffsPanelState/handoffsPanelState'

type HandoffOverviewPages = ReturnType<typeof useHandoffOverviewPages>

const filterLabels: Record<HandoffFilter, string> = {
  all: 'All handoffs',
  active: 'Active',
  queued: 'Queued',
  attention: 'Needs attention',
  completed: 'Completed',
}

function Summary(props: {
  summary: HandoffSummary
  onFilter: (filter: HandoffFilter) => void
}) {
  const parts: { filter: HandoffFilter; label: string; value: number }[] = [
    { filter: 'active', label: 'Active', value: props.summary.active },
    { filter: 'queued', label: 'Queued', value: props.summary.queued },
    { filter: 'attention', label: 'Needs attention', value: props.summary.attention },
  ]
  return (
    <div
      className='flex flex-wrap items-center gap-x-1 text-[11px] text-muted-foreground'
      data-testid='handoffs-summary'
    >
      {parts.map((part, index) => (
        <span key={part.filter} className='inline-flex items-center gap-1'>
          {index > 0 ? <span aria-hidden>·</span> : null}
          <button
            type='button'
            className={cn(
              'rounded-sm tabular-nums hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
              part.filter === 'attention' && part.value > 0 && 'text-warning',
            )}
            onClick={() => props.onFilter(part.filter)}
          >
            {part.label}: {part.value}
          </button>
        </span>
      ))}
    </div>
  )
}

/** The title, scope tabs, summary counts and filter above the list. */
export function HandoffsPanelHeader(props: {
  state: HandoffsPanelState
  update: (change: Partial<HandoffsPanelState>) => void
  scope: 'agent' | 'project'
  conversationId: string | null
  listId: string
  overview: HandoffOverviewPages
}) {
  const { state, update, scope, conversationId, listId, overview } = props
  return (
    <div className='flex min-w-0 flex-col gap-2 border-b border-border px-3 py-2'>
      <div className='flex min-w-0 items-center gap-2'>
        <ArrowRightLeftIcon
          aria-hidden
          className='size-3.5 shrink-0 text-muted-foreground'
        />
        <h2 className='text-sm font-semibold'>Handoffs</h2>
        <Tabs
          value={scope}
          onValueChange={(value) => update({ scope: value as 'agent' | 'project' })}
          className='ml-auto'
        >
          <PanelTabList animated>
            <PanelTabTrigger
              value='agent'
              className='px-2 text-xs'
              disabled={!conversationId}
              aria-controls={listId}
            >
              Current Agent
            </PanelTabTrigger>
            <PanelTabTrigger
              value='project'
              className='px-2 text-xs'
              aria-controls={listId}
            >
              Current Project
            </PanelTabTrigger>
          </PanelTabList>
        </Tabs>
      </div>
      {overview.first ? (
        <Summary
          summary={overview.first.summary}
          onFilter={(filter) => update({ filter, selectedHandoffId: null })}
        />
      ) : overview.loading ? (
        <Skeleton className='h-4 w-44' aria-hidden='true' />
      ) : null}
      <Select
        value={state.filter}
        onValueChange={(value) => update({ filter: value as HandoffFilter })}
      >
        <SelectTrigger
          size='sm'
          className='h-7 w-full text-xs'
          aria-label='Filter handoffs'
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(filterLabels) as HandoffFilter[]).map((filter) => (
            <SelectItem key={filter} value={filter} className='text-xs'>
              {filterLabels[filter]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function SelectedHandoff(props: {
  state: HandoffsPanelState
  update: (change: Partial<HandoffsPanelState>) => void
  onMissing: () => void
}) {
  const { state, update } = props
  const handoffId = state.selectedHandoffId
  if (!handoffId) return null
  return (
    <div className='flex h-full min-h-0 min-w-0 flex-col' data-testid='handoffs-panel'>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <HandoffDetail
          key={handoffId}
          handoffId={handoffId}
          tab={state.tab}
          selectedRevision={state.selectedRevision}
          selectedRunId={state.selectedRunId}
          onTabChange={(tab) => update({ tab })}
          onSelectRevision={(revision) =>
            update({ selectedRevision: revision, selectedRunId: null })
          }
          onSelectRun={(runId, revision) =>
            update({ selectedRunId: runId, selectedRevision: revision })
          }
          onResetSelection={() => update({ selectedRevision: null, selectedRunId: null })}
          onBack={() =>
            update({
              selectedHandoffId: null,
              selectedRevision: null,
              selectedRunId: null,
            })
          }
          onMissing={props.onMissing}
        />
      </div>
    </div>
  )
}

/** A failed refresh, with retry, and the first load's skeleton. */
export function HandoffsListStatus(props: { overview: HandoffOverviewPages }) {
  const { overview } = props
  return (
    <>
      {overview.error ? (
        <div className='px-1'>
          <ErrorMessage
            size='sm'
            message={
              overview.pages.length
                ? `Could not refresh handoffs (${overview.error}). The list below may be out of date.`
                : `Could not load handoffs: ${overview.error}`
            }
            actions={
              <Button
                type='button'
                size='sm'
                variant='outline'
                onClick={overview.refresh}
              >
                Retry
              </Button>
            }
          />
        </div>
      ) : null}
      {overview.loading && !overview.pages.length ? (
        <div
          className='flex flex-col gap-2.5 px-1'
          role='status'
          aria-label='Loading handoffs'
        >
          <div aria-hidden='true' className='flex flex-col gap-1.5'>
            <Skeleton className='h-4 w-1/2' />
            <Skeleton className='h-3 w-2/5' />
          </div>
          <div aria-hidden='true' className='flex flex-col gap-2 pl-3'>
            {[0, 1].map((item) => (
              <div key={item} className='flex flex-col gap-1.5 py-1'>
                <Skeleton className='h-3.5 w-4/5' />
                <Skeleton className='h-3 w-3/5' />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  )
}

export function HandoffsEmpty(props: {
  filter: HandoffFilter
  scope: 'agent' | 'project'
  relation: string | null | undefined
  update: (change: Partial<HandoffsPanelState>) => void
}) {
  const { scope, relation, update } = props
  return props.filter !== 'all' ? (
    <EmptyState
      className='min-h-40'
      title='No handoffs match this filter.'
      action={
        <Button
          type='button'
          size='sm'
          variant='outline'
          onClick={() => update({ filter: 'all' })}
        >
          Show all handoffs
        </Button>
      }
    />
  ) : scope === 'agent' ? (
    <EmptyState
      className='min-h-40'
      title='This conversation has no associated handoffs.'
      body={
        relation === 'manager'
          ? 'Initiatives and handoffs this Manager creates appear here.'
          : undefined
      }
      action={
        <Button
          type='button'
          size='sm'
          variant='outline'
          onClick={() => update({ scope: 'project' })}
        >
          Show the current project
        </Button>
      }
    />
  ) : (
    <EmptyState
      className='min-h-40'
      title='No handoffs yet.'
      body='Start a Manager conversation to plan and delegate implementation work.'
    />
  )
}
