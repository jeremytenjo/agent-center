import { ArrowLeftIcon } from 'lucide-react'
import { useEffect } from 'react'
import { useHandoffHistory, useHandoffView } from '../../../lib/useHandoffs/useHandoffs'
import { type HandoffsPanelTab } from '../../../lib/handoffsPanel/handoffsPanel'
import { Button } from '../../../../../components/ui/button'
import {
  PanelTabList,
  PanelTabTrigger,
} from '../../../../../components/ui/PanelTab/PanelTab'
import { Tabs, TabsContent } from '../../../../../components/ui/tabs'
import { StatusText } from '../StatusText/StatusText'
import { handoffStatusLabels } from '../utils/handoffLabels/handoffLabels'
import { resolveExecutionSelection } from '../utils/resolveExecutionSelection/resolveExecutionSelection'
import { HandoffArtifacts } from './HandoffArtifacts'
import { HandoffExchange } from './HandoffExchange'
import { HandoffLiveOutput } from './HandoffLiveOutput'
import {
  ExecutionSelectors,
  HandoffAttention,
  HandoffDetailSkeleton,
  HandoffPeople,
  LifecycleHistory,
} from './HandoffDetailParts/HandoffDetailParts'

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
    return <HandoffDetailSkeleton back={back} />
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
        <HandoffPeople
          view={view}
          manager={manager}
          implementationId={implementationId}
        />

        {view.revisions.length > 0 ? (
          <ExecutionSelectors
            view={view}
            selection={selection}
            onSelectRevision={props.onSelectRevision}
            onSelectRun={props.onSelectRun}
            onResetSelection={props.onResetSelection}
          />
        ) : null}

        <HandoffAttention
          view={view}
          manager={manager}
          implementationId={implementationId}
        />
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
          <LifecycleHistory history={history} conversations={view.conversations} />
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
