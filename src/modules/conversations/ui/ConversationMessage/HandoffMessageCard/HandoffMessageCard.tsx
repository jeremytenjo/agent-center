import { ChevronRightIcon, ListTreeIcon } from 'lucide-react'
import { useSyncExternalStore, type ReactNode } from 'react'

import { useHandoffView } from '@agent-center/modules/handoffs/lib/useHandoffs/useHandoffs'
import { type HandoffProvenance } from '@agent-center/modules/handoffs/lib/handoffProvenance/handoffProvenance'
import {
  handoffsPanelAvailable,
  openHandoffsPanel,
  subscribeHandoffsPanelHost,
  type HandoffsPanelTab,
} from '@agent-center/modules/handoffs/lib/handoffsPanel/handoffsPanel'
import {
  conversationHandoffMarkerSchema,
  type ConversationHandoffMarker,
} from '@agent-center/schemas/handoff.schema'
import { HandoffReportView } from '@agent-center/modules/handoffs/ui/HandoffsPanel/HandoffReportView/HandoffReportView'
import { StatusText } from '@agent-center/modules/handoffs/ui/HandoffsPanel/StatusText/StatusText'
import {
  clarificationStatusLabels,
  handoffStatusLabels,
} from '@agent-center/modules/handoffs/ui/HandoffsPanel/utils/handoffLabels/handoffLabels'
import { Button } from '@agent-center/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@agent-center/components/ui/collapsible'
import { HandoffProvenanceLine } from '../HandoffProvenanceLine/HandoffProvenanceLine'

function ViewHandoff(props: {
  handoffId: string
  revision?: number
  runId?: string
  tab?: HandoffsPanelTab
  label?: string
}) {
  const available = useSyncExternalStore(
    subscribeHandoffsPanelHost,
    handoffsPanelAvailable,
    () => false,
  )
  if (!available) return null
  return (
    <Button
      type='button'
      size='sm'
      variant='ghost'
      className='h-6 px-1.5 text-[11px]'
      onClick={() =>
        openHandoffsPanel({
          handoffId: props.handoffId,
          ...(props.revision ? { revision: props.revision } : {}),
          ...(props.runId ? { runId: props.runId } : {}),
          ...(props.tab ? { tab: props.tab } : {}),
        })
      }
    >
      <ListTreeIcon data-icon='inline-start' aria-hidden />
      {props.label ?? 'View handoff'}
    </Button>
  )
}

/** The handoff's current state, kept apart from what the message recorded at the time. */
function CurrentState(props: { handoffId: string; messageRevision?: number }) {
  const { data, error } = useHandoffView({ handoffId: props.handoffId })
  if (!data || data.handoff.id !== props.handoffId)
    return error ? (
      <span className='text-muted-foreground'>Current state unavailable</span>
    ) : null
  const status = handoffStatusLabels[data.handoff.status]
  return (
    <span className='inline-flex min-w-0 items-center gap-1 text-muted-foreground'>
      Now:
      <StatusText label={status.label} tone={status.tone} className='text-foreground' />
      {props.messageRevision && data.handoff.currentRevision !== props.messageRevision
        ? `at revision ${data.handoff.currentRevision}`
        : null}
    </span>
  )
}

function AssignmentCard(props: {
  marker: Extract<ConversationHandoffMarker, { kind: 'instructions' | 'report_request' }>
}) {
  const { marker } = props
  const { data } = useHandoffView({ handoffId: marker.handoffId })
  const view = data?.handoff.id === marker.handoffId ? data : null
  if (marker.kind === 'report_request')
    return (
      <div className='mb-1.5 flex flex-wrap items-center gap-2 text-[11px]'>
        <CurrentState handoffId={marker.handoffId} messageRevision={marker.revision} />
        <ViewHandoff
          handoffId={marker.handoffId}
          revision={marker.revision}
          runId={marker.runId}
          tab='live'
        />
      </div>
    )
  return (
    <div
      className='mb-2 flex min-w-0 flex-col gap-1 rounded-md border bg-background/60 p-2 text-[11px]'
      data-testid='handoff-assignment-card'
    >
      <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5'>
        <span className='truncate font-medium' title={marker.handoffTitle}>
          {marker.handoffTitle}
        </span>
        <span className='text-muted-foreground'>Revision {marker.revision} assigned</span>
        <CurrentState handoffId={marker.handoffId} messageRevision={marker.revision} />
        <span className='ml-auto'>
          <ViewHandoff
            handoffId={marker.handoffId}
            revision={marker.revision}
            runId={marker.runId}
            tab='live'
          />
        </span>
      </div>
      {view ? (
        <div className='truncate text-muted-foreground' title={view.initiative.title}>
          Initiative: {view.initiative.title}
        </div>
      ) : null}
    </div>
  )
}

function OutcomeCard(props: {
  marker: Extract<ConversationHandoffMarker, { kind: 'report' | 'failure' }>
}) {
  const { marker } = props
  const { data } = useHandoffView({ handoffId: marker.handoffId })
  const view = data?.handoff.id === marker.handoffId ? data : null
  const report = view?.reports.find((item) => item.runId === marker.runId) ?? null
  return (
    <div
      className='mb-2 flex min-w-0 flex-col gap-1.5 rounded-md border bg-background/60 p-2 text-[11px]'
      data-testid='handoff-report-card'
    >
      <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5'>
        <span className='truncate font-medium' title={marker.handoffTitle}>
          {marker.handoffTitle}
        </span>
        <span className='text-muted-foreground'>Revision {marker.revision}</span>
        <CurrentState handoffId={marker.handoffId} messageRevision={marker.revision} />
        <span className='ml-auto flex items-center gap-1'>
          <ViewHandoff
            handoffId={marker.handoffId}
            revision={marker.revision}
            runId={marker.runId}
            tab='exchange'
            label='View exchange'
          />
          {report?.filesChanged.length ? (
            <ViewHandoff
              handoffId={marker.handoffId}
              revision={marker.revision}
              runId={marker.runId}
              tab='artifacts'
              label='Artifacts'
            />
          ) : null}
        </span>
      </div>
      {report ? <HandoffReportView report={report} compact /> : null}
    </div>
  )
}

/**
 * A question routed between an implementation agent and its Manager: the
 * question (or the user's decision) in the Manager thread, the Manager's
 * answer in the implementation thread. It shows the question's current state
 * from the clarification record and never presents the answer as the user's.
 */
function ClarificationCard(props: {
  marker: Extract<
    ConversationHandoffMarker,
    { kind: 'clarification_request' | 'clarification_response' }
  >
}) {
  const { marker } = props
  const { data } = useHandoffView({ handoffId: marker.handoffId })
  const clarification =
    data?.handoff.id === marker.handoffId
      ? (data.clarifications.find((item) => item.id === marker.clarificationId) ?? null)
      : null
  const status = clarification ? clarificationStatusLabels[clarification.status] : null
  const title =
    marker.kind === 'clarification_response'
      ? 'Answer from the Manager'
      : marker.stage === 'decision'
        ? 'Your decision, for the Manager'
        : 'Question from the implementation agent'
  return (
    <div
      className='mb-2 flex min-w-0 flex-col gap-1 rounded-md border bg-background/60 p-2 text-[11px]'
      data-testid='handoff-clarification-card'
    >
      <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5'>
        <span className='font-medium'>{title}</span>
        <span className='truncate text-muted-foreground' title={marker.handoffTitle}>
          {marker.handoffTitle} · revision {marker.revision}
        </span>
        {status ? (
          <span className='inline-flex items-center gap-1 text-muted-foreground'>
            Now:
            <StatusText
              label={status.label}
              tone={status.tone}
              className='text-foreground'
            />
          </span>
        ) : null}
        <span className='ml-auto'>
          <ViewHandoff
            handoffId={marker.handoffId}
            revision={marker.revision}
            runId={marker.runId}
            tab='exchange'
            label='View exchange'
          />
        </span>
      </div>
      {clarification && marker.kind === 'clarification_request' ? (
        <p className='line-clamp-3 text-pretty whitespace-pre-wrap'>
          {clarification.question}
        </p>
      ) : null}
    </div>
  )
}

function NoticeHandoffs(props: {
  items: Extract<ConversationHandoffMarker, { kind: 'notices' }>['items']
}) {
  const handoffIds = [
    ...new Set(props.items.flatMap((item) => (item.handoffId ? [item.handoffId] : []))),
  ].slice(0, 5)
  if (!handoffIds.length) return null
  return (
    <div className='mb-1.5 flex flex-col gap-0.5 text-[11px]'>
      {handoffIds.map((handoffId) => (
        <NoticeHandoff key={handoffId} handoffId={handoffId} />
      ))}
    </div>
  )
}

function NoticeHandoff(props: { handoffId: string }) {
  const { data } = useHandoffView({ handoffId: props.handoffId })
  const view = data?.handoff.id === props.handoffId ? data : null
  if (!view) return null
  return (
    <div className='flex min-w-0 items-center gap-2'>
      <span className='truncate' title={view.handoff.title}>
        {view.handoff.title}
      </span>
      <CurrentState handoffId={props.handoffId} />
      <ViewHandoff handoffId={props.handoffId} label='View' />
    </div>
  )
}

/**
 * A message Agent Center delivered for a handoff, with compact context from
 * the shared handoff record: the assignment in an implementation thread, the
 * structured report in the Manager thread, and the handoffs a notice is
 * about. What the message recorded at the time (its revision, its outcome)
 * is kept; the handoff's current state is shown beside it as "Now". The
 * message text stays the model's context; a delivered report's full text is
 * collapsed under the summary so the thread does not show it twice. The
 * provenance line keeps the link to the other side of the exchange.
 */
export function HandoffMessageCard(props: {
  marker: unknown
  provenance: HandoffProvenance
  children: ReactNode
}) {
  const parsed = conversationHandoffMarkerSchema.safeParse(props.marker)
  const marker = parsed.success ? parsed.data : null
  const line = <HandoffProvenanceLine provenance={props.provenance} />
  if (!marker)
    return (
      <>
        {line}
        {props.children}
      </>
    )
  if (marker.kind === 'clarification_request' || marker.kind === 'clarification_response')
    return (
      <>
        {line}
        <ClarificationCard marker={marker} />
        {marker.kind === 'clarification_request' ? (
          <Collapsible>
            <CollapsibleTrigger className='group flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground hover:underline'>
              <ChevronRightIcon
                aria-hidden
                className='size-3 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none'
              />
              Full message delivered to the Manager
            </CollapsibleTrigger>
            <CollapsibleContent className='pt-1.5'>{props.children}</CollapsibleContent>
          </Collapsible>
        ) : (
          props.children
        )}
      </>
    )
  if (marker.kind === 'report' || marker.kind === 'failure')
    return (
      <>
        {line}
        <OutcomeCard marker={marker} />
        <Collapsible>
          <CollapsibleTrigger className='group flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground hover:underline'>
            <ChevronRightIcon
              aria-hidden
              className='size-3 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none'
            />
            Full message delivered to the Manager
          </CollapsibleTrigger>
          <CollapsibleContent className='pt-1.5'>{props.children}</CollapsibleContent>
        </Collapsible>
      </>
    )
  return (
    <>
      {line}
      {marker.kind === 'notices' ? <NoticeHandoffs items={marker.items} /> : null}
      {marker.kind === 'instructions' || marker.kind === 'report_request' ? (
        <AssignmentCard marker={marker} />
      ) : null}
      {props.children}
    </>
  )
}
