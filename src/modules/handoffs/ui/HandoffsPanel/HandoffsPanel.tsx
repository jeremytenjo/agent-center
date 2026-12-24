import { useEffect, useId, useState } from 'react'

import { useActiveConversationId } from '../../../conversations/lib/useActiveConversationId/useActiveConversationId'
import { useHandoffOverviewPages } from '../../lib/useHandoffOverviewPages/useHandoffOverviewPages'
import { useHandoffOverview } from '../../lib/useHandoffs/useHandoffs'
import {
  HANDOFFS_PANEL_REQUEST_EVENT,
  takeHandoffsPanelRequest,
  type HandoffsPanelRequest,
} from '../../lib/handoffsPanel/handoffsPanel'
import { Button } from '../../../../components/ui/button'
import { HandoffsList } from './HandoffsList/HandoffsList'
import {
  HandoffsEmpty,
  HandoffsListStatus,
  HandoffsPanelHeader,
  SelectedHandoff,
} from './HandoffsPanelParts/HandoffsPanelParts'
import { groupByManager } from './utils/groupByManager/groupByManager'
import {
  loadHandoffsPanelState,
  saveHandoffsPanelState,
  type HandoffsPanelState,
} from './utils/handoffsPanelState/handoffsPanelState'

/**
 * The panel's persisted state, and the requests other parts of the app send
 * to open it on a filter or a handoff.
 */
function useHandoffsPanelState() {
  const [state, setState] = useState<HandoffsPanelState>(
    () => loadHandoffsPanelState().state,
  )
  const [notice, setNotice] = useState<string | null>(null)
  const update = (change: Partial<HandoffsPanelState>) =>
    setState((current) => {
      const next = { ...current, ...change }
      saveHandoffsPanelState({ state: next })
      return next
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
  return { state, update, notice, setNotice }
}

/**
 * The Handoffs workspace panel: what the Managers have delegated, where it
 * runs, and what needs the person. It reads the shared handoff resources and
 * offers only exceptional interventions (the initiative controls); routine
 * coordination stays with the Manager.
 */
export function HandoffsPanel() {
  const { state, update, notice, setNotice } = useHandoffsPanelState()
  // The scope tabs switch the list below; there is no separate tab panel.
  const listId = useId()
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

  if (state.selectedHandoffId)
    return (
      <div className='flex h-full min-h-0 min-w-0 flex-col' data-testid='handoffs-panel'>
        <div className='min-h-0 flex-1 overflow-y-auto'>
          <SelectedHandoff
            state={state}
            update={update}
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
      <HandoffsPanelHeader
        state={state}
        update={update}
        scope={scope}
        conversationId={conversationId}
        listId={listId}
        overview={overview}
      />
      <div id={listId} className='min-h-0 flex-1 overflow-y-auto px-2 py-2'>
        {notice ? (
          <p role='status' className='px-1 pb-2 text-[11px] text-muted-foreground'>
            {notice}
          </p>
        ) : null}
        <HandoffsListStatus overview={overview} />
        {empty ? (
          <HandoffsEmpty
            filter={state.filter}
            scope={scope}
            relation={relation}
            update={update}
          />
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
