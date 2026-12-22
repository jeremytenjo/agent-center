import { ArrowRightLeftIcon } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import { useActiveConversationId } from '@agent-center/modules/conversations/lib/useActiveConversationId/useActiveConversationId'
import { useHandoffOverviewPages } from '../../lib/useHandoffOverviewPages/useHandoffOverviewPages'
import { useHandoffOverview } from '../../lib/useHandoffs/useHandoffs'
import {
  HANDOFFS_PANEL_REQUEST_EVENT,
  takeHandoffsPanelRequest,
  type HandoffsPanelRequest,
} from '../../lib/handoffsPanel/handoffsPanel'
import type {
  HandoffFilter,
  HandoffSummary,
} from '@agent-center/schemas/handoffView.schema'
import { cn } from 'cn'
import { EmptyState } from '@agent-center/components/ui/Ui'
import { Button } from '@agent-center/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@agent-center/components/ui/select'
import { Skeleton } from '@agent-center/components/ui/skeleton'
import {
  PanelTabList,
  PanelTabTrigger,
} from '@agent-center/components/ui/PanelTab/PanelTab'
import { Tabs } from '@agent-center/components/ui/tabs'
import { HandoffDetail } from './HandoffDetail/HandoffDetail'
import { HandoffsList } from './HandoffsList/HandoffsList'
import { groupByManager } from './utils/groupByManager/groupByManager'
import {
  loadHandoffsPanelState,
  saveHandoffsPanelState,
  type HandoffsPanelState,
} from './utils/handoffsPanelState/handoffsPanelState'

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

/**
 * The Handoffs workspace panel: what the Managers have delegated, where it
 * runs, and what needs the person. It reads the shared handoff resources and
 * offers only exceptional interventions (the initiative controls); routine
 * coordination stays with the Manager.
 */
export function HandoffsPanel() {
  const [state, setState] = useState<HandoffsPanelState>(
    () => loadHandoffsPanelState().state,
  )
  const [notice, setNotice] = useState<string | null>(null)
  // The scope tabs switch the list below; there is no separate tab panel.
  const listId = useId()
  const update = (change: Partial<HandoffsPanelState>) =>
    setState((current) => {
      const next = { ...current, ...change }
      saveHandoffsPanelState({ state: next })
      return next
    })
  const { conversationId } = useActiveConversationId()
  // The active conversation's relationship decides the default scope.
  const agent = useHandoffOverview({ conversationId, enabled: Boolean(conversationId) })
  const relation =
    agent.data?.scope.conversationId === conversationId
      ? agent.data?.scope.relation
      : null
  const related = relation === 'manager' || relation === 'implementation'
  const scope = state.scope ?? (conversationId && related ? 'agent' : 'project')
  const scopedConversationId = scope === 'agent' ? conversationId : null
  const overview = useHandoffOverviewPages({
    conversationId: scopedConversationId,
    filter: state.filter,
    enabled: scope === 'project' || Boolean(conversationId),
  })

  useEffect(() => {
    const apply = (request: HandoffsPanelRequest | null) => {
      if (!request) return
      setNotice(null)
      update({
        ...(request.filter ? { filter: request.filter } : {}),
        ...(request.handoffId
          ? {
              selectedHandoffId: request.handoffId,
              selectedRevision: request.revision ?? null,
              selectedRunId: request.runId ?? null,
            }
          : {}),
        ...(request.tab ? { tab: request.tab } : {}),
        // A filter request lists the whole project's matches.
        ...(request.filter && !request.handoffId
          ? {
              selectedHandoffId: null,
              selectedRevision: null,
              selectedRunId: null,
              scope: 'project',
            }
          : {}),
      })
    }
    apply(takeHandoffsPanelRequest())
    const listener = () => apply(takeHandoffsPanelRequest())
    window.addEventListener(HANDOFFS_PANEL_REQUEST_EVENT, listener)
    return () => window.removeEventListener(HANDOFFS_PANEL_REQUEST_EVENT, listener)
  }, [])

  const header = (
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

  if (state.selectedHandoffId)
    return (
      <div className='flex h-full min-h-0 min-w-0 flex-col' data-testid='handoffs-panel'>
        <div className='min-h-0 flex-1 overflow-y-auto'>
          <HandoffDetail
            key={state.selectedHandoffId}
            handoffId={state.selectedHandoffId}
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
            onResetSelection={() =>
              update({ selectedRevision: null, selectedRunId: null })
            }
            onBack={() =>
              update({
                selectedHandoffId: null,
                selectedRevision: null,
                selectedRunId: null,
              })
            }
            onMissing={() => {
              setNotice('That handoff is no longer available in this project.')
              update({
                selectedHandoffId: null,
                selectedRevision: null,
                selectedRunId: null,
              })
            }}
          />
        </div>
      </div>
    )

  const { groups, conversations } = groupByManager({ pages: overview.pages })
  const toggle = (
    key: 'collapsedManagers' | 'collapsedInitiatives',
    id: string,
    open: boolean,
  ) =>
    update({
      [key]: open
        ? state[key].filter((item) => item !== id)
        : [...state[key].filter((item) => item !== id), id],
    })
  const empty = !overview.loading && !overview.error && groups.length === 0
  return (
    <div className='flex h-full min-h-0 min-w-0 flex-col' data-testid='handoffs-panel'>
      {header}
      <div id={listId} className='min-h-0 flex-1 overflow-y-auto px-2 py-2'>
        {notice ? (
          <p role='status' className='px-1 pb-2 text-[11px] text-muted-foreground'>
            {notice}
          </p>
        ) : null}
        {overview.error ? (
          <div role='alert' className='flex flex-col gap-2 px-1 text-xs text-destructive'>
            <span className='text-pretty'>
              {overview.pages.length
                ? `Could not refresh handoffs (${overview.error}). The list below may be out of date.`
                : `Could not load handoffs: ${overview.error}`}
            </span>
            <Button
              type='button'
              size='sm'
              variant='outline'
              className='w-fit'
              onClick={overview.refresh}
            >
              Retry
            </Button>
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
        {empty ? (
          state.filter !== 'all' ? (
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
        ) : null}
        <HandoffsList
          groups={groups}
          conversations={conversations}
          collapsedManagers={state.collapsedManagers}
          collapsedInitiatives={state.collapsedInitiatives}
          onToggleManager={(id, open) => toggle('collapsedManagers', id, open)}
          onToggleInitiative={(id, open) => toggle('collapsedInitiatives', id, open)}
          onSelect={(handoffId) => {
            setNotice(null)
            update({ selectedHandoffId: handoffId })
          }}
          hideManagerHeader={
            scope === 'agent' && relation === 'manager' && groups.length === 1
          }
        />
        {overview.hasMore ? (
          <Button
            type='button'
            size='sm'
            variant='ghost'
            className='mt-1 w-full'
            disabled={overview.loadingMore}
            onClick={overview.loadMore}
          >
            {overview.loadingMore ? 'Loading…' : 'Load older initiatives'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
