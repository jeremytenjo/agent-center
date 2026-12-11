import { ArrowLeftIcon, ChevronRightIcon, CircleAlertIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useHandoffHistory, useHandoffView } from '../../../hooks/useHandoffs/useHandoffs'
import type { HandoffsPanelTab } from '../../../lib/handoffsPanel/handoffsPanel'
import { InitiativeControls } from '../../InitiativeControls/InitiativeControls'
import { Button } from '../../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible'
import { Skeleton } from '../../ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs'
import { ConversationLink } from '../ConversationLink/ConversationLink'
import { StatusText } from '../StatusText/StatusText'
import {
  handoffStatusLabels,
  initiativeStatusLabels,
} from '../utils/handoffLabels/handoffLabels'
import { HandoffArtifacts } from './HandoffArtifacts'
import { HandoffExchange } from './HandoffExchange'
import { HandoffLiveOutput } from './HandoffLiveOutput'
import { HandoffTimeline } from './HandoffTimeline'

/**
 * One handoff inside the Handoffs panel: who asked for it, where it runs,
 * why it waits or needs the person, and three tabs over its records. Nothing
 * here edits instructions, assigns conversations, or dispatches work; the
 * Manager stays responsible for that.
 */
export function HandoffDetail(props: {
  handoffId: string
  tab: HandoffsPanelTab
  onTabChange: (tab: HandoffsPanelTab) => void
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
      <div className='flex flex-col gap-2 p-3'>
        {back}
        <Skeleton className='h-5 w-2/3' />
        <Skeleton className='h-24' aria-label='Loading handoff' />
      </div>
    )
  }
  const status = handoffStatusLabels[view.handoff.status]
  const manager = view.conversations[view.handoff.managerConversationId]
  const implementationId =
    view.handoff.destinationConversationId ?? view.runs.at(-1)?.destinationConversationId
  const initiativeStatus = initiativeStatusLabels[view.initiative.status]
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
        {view.attention ? (
          <p
            role='status'
            className='flex items-start gap-1.5 rounded-md bg-warning/10 p-2 text-[11px] text-pretty'
          >
            <CircleAlertIcon
              aria-hidden
              className='mt-px size-3.5 shrink-0 text-warning'
            />
            {view.attention.reason}
          </p>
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
        <TabsList className='w-full'>
          <TabsTrigger value='exchange'>Exchange</TabsTrigger>
          <TabsTrigger value='live'>Live Output</TabsTrigger>
          <TabsTrigger value='artifacts'>Artifacts</TabsTrigger>
        </TabsList>
        <TabsContent value='exchange' className='flex min-w-0 flex-col gap-4 pt-2'>
          <HandoffExchange view={view} events={history.data?.events ?? []} />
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
          <HandoffLiveOutput view={view} />
        </TabsContent>
        <TabsContent value='artifacts' className='pt-2'>
          <HandoffArtifacts view={view} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
