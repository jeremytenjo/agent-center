import {
  ArrowLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  RotateCcwIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { useHandoffHistory, useHandoffView } from '../../../lib/useHandoffs/useHandoffs'
import { type HandoffsPanelTab } from '../../../lib/handoffsPanel/handoffsPanel'
import { InitiativeControls } from '../../InitiativeControls/InitiativeControls'
import { Button } from '../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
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
import { Tabs, TabsContent } from '../../../../../components/ui/tabs'
import { ConversationLink } from '../ConversationLink/ConversationLink'
import { StatusText } from '../StatusText/StatusText'
import {
  formatTime,
  handoffStatusLabels,
  initiativeStatusLabels,
  runStatusLabels,
} from '../utils/handoffLabels/handoffLabels'
import { resolveExecutionSelection } from '../utils/resolveExecutionSelection/resolveExecutionSelection'
import { HandoffArtifacts } from './HandoffArtifacts'
import { HandoffExchange } from './HandoffExchange'
import { HandoffLiveOutput } from './HandoffLiveOutput'
import { HandoffTimeline } from './HandoffTimeline'

/**
 * One handoff inside the Handoffs panel: who asked for it, where it runs,
 * shared revision and execution-attempt selectors, why it waits or needs the
 * person, and three tabs over its records. Nothing here edits instructions,
 * assigns conversations, or dispatches work; the Manager stays responsible.
 */
export function HandoffDetail(props: {
  handoffId: string
  tab: HandoffsPanelTab
  selectedRevision: number | null
  selectedRunId: string | null
  onTabChange: (tab: HandoffsPanelTab) => void
  onSelectRevision: (revision: number) => void
  onSelectRun: (runId: string, revision: number) => void
  onResetSelection: () => void
  onBack: () => void
  /** The handoff does not exist in this project (for example a stale restored selection). */
  onMissing: () => void
}) {
  const resource = useHandoffView({ handoffId: props.handoffId, evidence: true })
  const history = useHandoffHistory({ handoffId: props.handoffId })
  const [initiativeOpen, setInitiativeOpen] = useState(false)
  const view = resource.data?.handoff.id === props.handoffId ? resource.data : null
  const missing =
    !view && Boolean(resource.error && /does not exist/i.test(resource.error))
  const { onMissing } = props
  useEffect(() => {
    if (missing) onMissing()
  }, [missing, onMissing])

  const back = (
    <Button
      type='button'
      variant='ghost'
      size='sm'
      className='-ml-2 w-fit'
      onClick={props.onBack}
    >
      <ArrowLeftIcon data-icon='inline-start' aria-hidden />
      All handoffs
    </Button>
  )
  if (!view) {
    if (resource.error)
      return (
        <div className='flex flex-col gap-2 p-3'>
          {back}
          <p role='alert' className='text-xs text-pretty text-destructive'>
            {/not found|no handoff|does not exist/i.test(resource.error)
              ? 'This handoff is no longer available in this project.'
              : `Could not load this handoff: ${resource.error}`}
          </p>
        </div>
      )
    return (
      <div
        className='flex min-w-0 flex-col gap-3 p-3'
        role='status'
        aria-label='Loading handoff'
      >
        <div className='flex min-w-0 flex-col gap-1.5'>
          {back}
          <Skeleton aria-hidden='true' className='h-5 w-2/3' />
          <Skeleton aria-hidden='true' className='h-3.5 w-36' />
          <div aria-hidden='true' className='flex flex-col gap-1.5 pt-0.5'>
            {[0, 1, 2].map((item) => (
              <div key={item} className='flex items-center gap-2'>
                <Skeleton className='h-3 w-24 shrink-0' />
                <Skeleton className='h-3 w-36' />
              </div>
            ))}
          </div>
          <div
            aria-hidden='true'
            className='mt-1 flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2'
          >
            <Skeleton className='h-7 min-w-0 flex-1 rounded-md' />
            <Skeleton className='h-7 min-w-0 flex-1 rounded-md' />
          </div>
        </div>
        <div aria-hidden='true' className='flex flex-col gap-2.5'>
          <Skeleton className='h-8 w-56 rounded-md' />
          <Skeleton className='h-24 w-full rounded-md' />
        </div>
      </div>
    )
  }

  const { selection } = resolveExecutionSelection({
    view,
    selectedRevision: props.selectedRevision,
    selectedRunId: props.selectedRunId,
  })
  const status = handoffStatusLabels[view.handoff.status]
  const manager = view.conversations[view.handoff.managerConversationId]
  const implementationId =
    selection.run?.destinationConversationId ??
    view.handoff.destinationConversationId ??
    view.runs.at(-1)?.destinationConversationId
  const initiativeStatus = initiativeStatusLabels[view.initiative.status]

  const inspectAttempt = (args: {
    runId: string
    revision: number
    tab: HandoffsPanelTab
  }) => {
    props.onSelectRun(args.runId, args.revision)
    props.onTabChange(args.tab)
  }

  return (
    <div className='flex min-w-0 flex-col gap-3 p-3' data-testid='handoff-detail'>
      <div className='flex min-w-0 flex-col gap-1.5'>
        {back}
        <h3 className='text-sm font-semibold text-balance [overflow-wrap:anywhere]'>
          {view.handoff.title}
        </h3>
        <div className='flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground'>
          <StatusText
            label={status.label}
            tone={status.tone}
            className='text-foreground'
          />
          <span>Revision {view.handoff.currentRevision}</span>
          {resource.error ? (
            <span className='text-warning' title={resource.error}>
              Could not refresh; showing the last loaded state
            </span>
          ) : null}
        </div>
        <div className='flex min-w-0 flex-col gap-0.5 text-[11px]'>
          <div className='flex min-w-0 items-center gap-2'>
            <span className='w-24 shrink-0 text-muted-foreground'>Manager</span>
            <ConversationLink conversation={manager} />
          </div>
          <div className='flex min-w-0 items-center gap-2'>
            <span className='w-24 shrink-0 text-muted-foreground'>Implementation</span>
            <ConversationLink
              conversation={
                implementationId ? view.conversations[implementationId] : null
              }
            />
          </div>
          <Collapsible open={initiativeOpen} onOpenChange={setInitiativeOpen}>
            <div className='flex min-w-0 items-center gap-2'>
              <span className='w-24 shrink-0 text-muted-foreground'>Initiative</span>
              <CollapsibleTrigger className='group flex min-w-0 items-center gap-1 hover:underline'>
                <span className='truncate' title={view.initiative.title}>
                  {view.initiative.title}
                </span>
                <span className='shrink-0 text-muted-foreground'>
                  · {initiativeStatus.label}
                </span>
                <ChevronRightIcon
                  aria-hidden
                  className='size-3 shrink-0 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none'
                />
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <div className='pt-1.5'>
                <InitiativeControls initiativeId={view.initiative.id} showClosed />
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>

        {view.revisions.length > 0 ? (
          <div
            className='flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2'
            data-testid='handoff-execution-selectors'
          >
            <div className='flex flex-wrap items-center gap-1.5'>
              <Select
                value={String(
                  selection.revision?.revision ?? view.handoff.currentRevision,
                )}
                onValueChange={(value) => props.onSelectRevision(Number(value))}
              >
                <SelectTrigger
                  size='sm'
                  className='h-7 min-w-0 flex-1 text-xs'
                  aria-label='Select revision'
                  data-testid='handoff-revision-select'
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...view.revisions].reverse().map((rev) => (
                    <SelectItem
                      key={rev.revision}
                      value={String(rev.revision)}
                      className='text-xs'
                    >
                      Rev {rev.revision}
                      {rev.revision === view.handoff.currentRevision
                        ? ' (Current)'
                        : ''}{' '}
                      · Scope v{rev.scopeVersion} ·{' '}
                      {formatTime({ value: rev.createdAt }).text}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {selection.revisionRuns.length > 0 ? (
                <Select
                  value={selection.run?.id ?? ''}
                  onValueChange={(runId) => {
                    const matched = view.runs.find((item) => item.id === runId)
                    if (matched) props.onSelectRun(matched.id, matched.revision)
                  }}
                >
                  <SelectTrigger
                    size='sm'
                    className='h-7 min-w-0 flex-1 text-xs'
                    aria-label='Select execution attempt'
                    data-testid='handoff-attempt-select'
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[...selection.revisionRuns].reverse().map((run) => {
                      const num = view.runs.findIndex((item) => item.id === run.id) + 1
                      const hasReport = view.reports.some((r) => r.runId === run.id)
                      const convTitle =
                        view.conversations[run.destinationConversationId]?.title ??
                        'Implementation'
                      return (
                        <SelectItem key={run.id} value={run.id} className='text-xs'>
                          Attempt {num} · {runStatusLabels[run.status].label} ·{' '}
                          {convTitle}
                          {hasReport ? ' · Report' : ''}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              ) : (
                <span className='text-[11px] text-muted-foreground'>
                  No execution attempts yet
                </span>
              )}
            </div>
            {selection.isViewingHistorical ? (
              <div className='flex items-center justify-between gap-2 text-[11px] text-muted-foreground'>
                <span>Inspecting historical execution</span>
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='h-6 px-1.5 text-[11px]'
                  onClick={props.onResetSelection}
                >
                  <RotateCcwIcon data-icon='inline-start' aria-hidden />
                  Return to current
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {view.attention ? (
          <div role='status' className='min-w-0'>
            <ul aria-label='Needs your attention' className='flex min-w-0 flex-col gap-1'>
              {(view.attentions.length ? view.attentions : [view.attention]).map(
                (attention) => {
                  // Each action opens where it is taken: the approval card lives
                  // in the implementation conversation, a decision in the Manager's.
                  const target =
                    attention.kind === 'permission' || attention.kind === 'clarification'
                      ? implementationId
                        ? view.conversations[implementationId]
                        : null
                      : attention.kind === 'decision'
                        ? manager
                        : null
                  return (
                    <li
                      key={attention.kind}
                      className='flex items-start gap-1.5 rounded-md bg-warning/10 p-2 text-[11px] text-pretty'
                    >
                      <CircleAlertIcon
                        aria-hidden
                        className='mt-px size-3.5 shrink-0 text-warning'
                      />
                      <span className='flex min-w-0 flex-col gap-0.5'>
                        <span>{attention.reason}</span>
                        {target ? (
                          <ConversationLink
                            conversation={target}
                            className='self-start'
                            label={
                              attention.kind === 'decision'
                                ? 'Open the Manager conversation'
                                : 'Open the implementation conversation'
                            }
                          />
                        ) : null}
                      </span>
                    </li>
                  )
                },
              )}
            </ul>
          </div>
        ) : view.waiting ? (
          <p className='rounded-md bg-muted/50 p-2 text-[11px] text-pretty text-muted-foreground'>
            {view.waiting.reason}
          </p>
        ) : null}
      </div>
      <Tabs
        value={props.tab}
        onValueChange={(value) => props.onTabChange(value as HandoffsPanelTab)}
        className='min-w-0'
      >
        <PanelTabList animated>
          <PanelTabTrigger value='exchange'>Exchange</PanelTabTrigger>
          <PanelTabTrigger value='live'>Live Output</PanelTabTrigger>
          <PanelTabTrigger value='artifacts'>Artifacts</PanelTabTrigger>
        </PanelTabList>
        <TabsContent value='exchange' className='flex min-w-0 flex-col gap-4 pt-2'>
          <HandoffExchange
            view={view}
            events={history.data?.events ?? []}
            selectedRevision={selection.revision?.revision ?? null}
            selectedRunId={selection.run?.id ?? null}
            onInspectAttempt={inspectAttempt}
          />
          <Collapsible>
            <CollapsibleTrigger className='group flex items-center gap-1 text-xs font-semibold hover:underline'>
              <ChevronRightIcon
                aria-hidden
                className='size-3 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none'
              />
              Lifecycle history
            </CollapsibleTrigger>
            <CollapsibleContent className='pt-2'>
              {history.error && !history.data ? (
                <p role='alert' className='text-[11px] text-destructive'>
                  Could not load the history: {history.error}
                </p>
              ) : (
                <HandoffTimeline
                  events={history.data?.events ?? []}
                  conversations={view.conversations}
                />
              )}
            </CollapsibleContent>
          </Collapsible>
        </TabsContent>
        <TabsContent value='live' className='pt-2'>
          <HandoffLiveOutput
            view={view}
            selection={selection}
            activeTab={props.tab === 'live'}
            onSelectRun={props.onSelectRun}
            onOpenArtifacts={() => props.onTabChange('artifacts')}
          />
        </TabsContent>
        <TabsContent value='artifacts' className='pt-2'>
          <HandoffArtifacts
            view={view}
            selection={selection}
            activeTab={props.tab === 'artifacts'}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
