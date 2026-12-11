import { ArrowUpRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { useNow } from '../../../hooks/useNow/useNow'
import { openConversation } from '../../../lib/openConversation/openConversation'
import type { HandoffView } from '../../../schemas/handoffView.schema'
import { Button } from '../../ui/button'
import { ConversationLink } from '../ConversationLink/ConversationLink'
import { StatusText } from '../StatusText/StatusText'
import {
  describeActor,
  formatDuration,
  formatTime,
  runStatusLabels,
} from '../utils/handoffLabels/handoffLabels'

function Field(props: { label: string; children: ReactNode }) {
  return (
    <div className='flex min-w-0 items-baseline gap-2 text-[11px]'>
      <span className='w-24 shrink-0 text-muted-foreground'>{props.label}</span>
      <span className='min-w-0 truncate'>{props.children}</span>
    </div>
  )
}

/**
 * What Agent Center knows about execution, from its own records: the current
 * attempt, its conversation and timing, every attempt and assignment. It
 * shows no terminal output or tool calls; those stay in the implementation
 * conversation, which this tab opens.
 */
export function HandoffLiveOutput(props: { view: HandoffView }) {
  const { view } = props
  const { now } = useNow()
  const current =
    [...view.runs]
      .reverse()
      .find((run) => ['running', 'reserved'].includes(run.status)) ??
    view.runs.at(-1) ??
    null
  const conversation = current
    ? view.conversations[current.destinationConversationId]
    : null
  const elapsed =
    current?.startedAt && (current.completedAt || current.status === 'running')
      ? formatDuration({
          ms:
            (current.completedAt ? Date.parse(current.completedAt) : now) -
            Date.parse(current.startedAt),
        }).text
      : null
  return (
    <div className='flex min-w-0 flex-col gap-3' data-testid='handoff-live-output'>
      {current ? (
        <section className='flex min-w-0 flex-col gap-1'>
          <div className='text-xs font-semibold'>
            {current.status === 'running' || current.status === 'reserved'
              ? 'Current attempt'
              : 'Latest attempt'}
          </div>
          <Field label='Status'>
            <StatusText {...runStatusLabels[current.status]} />
          </Field>
          <Field label='Conversation'>
            <ConversationLink conversation={conversation} />
          </Field>
          {conversation?.modelId ? (
            <Field label='Model'>{conversation.modelId}</Field>
          ) : null}
          <Field label='Revision'>{current.revision}</Field>
          <Field label='Started'>
            {current.startedAt
              ? formatTime({ value: current.startedAt }).text
              : 'Not started'}
          </Field>
          {elapsed ? <Field label='Duration'>{elapsed}</Field> : null}
          {current.workspaceBranch ? (
            <Field label='Branch'>{current.workspaceBranch}</Field>
          ) : null}
          {current.providerSessionId ? (
            <Field label='Session'>
              <span title={current.providerSessionId}>{current.providerSessionId}</span>
            </Field>
          ) : null}
          {current.failure ? (
            <p className='text-[11px] text-pretty text-destructive [overflow-wrap:anywhere]'>
              {current.failure}
            </p>
          ) : null}
        </section>
      ) : (
        <p className='text-xs text-muted-foreground'>
          {view.waiting?.reason ??
            'No execution attempt has started for this handoff yet.'}
        </p>
      )}
      <div className='flex flex-col gap-1.5 rounded-md bg-muted/40 p-2 text-[11px] text-pretty text-muted-foreground'>
        The implementation conversation holds the full execution activity: the agent's
        messages, tool calls, and terminal output.
        {conversation?.exists ? (
          <Button
            type='button'
            size='sm'
            variant='outline'
            className='w-fit'
            onClick={() => openConversation({ conversationId: conversation.id })}
          >
            Open implementation conversation
            <ArrowUpRightIcon data-icon='inline-end' aria-hidden />
          </Button>
        ) : null}
      </div>
      <section className='flex min-w-0 flex-col gap-1' data-testid='handoff-attempts'>
        <div className='text-xs font-semibold'>Execution attempts</div>
        {view.runs.length === 0 ? (
          <p className='text-[11px] text-muted-foreground'>None yet.</p>
        ) : null}
        {view.runs.map((run, index) => {
          const report = view.reports.some((item) => item.runId === run.id)
          const delivery = view.deliveries.find(
            (item) =>
              item.runId === run.id &&
              (item.purpose === 'implementation_instructions' ||
                item.purpose === 'revision_instructions'),
          )
          return (
            <div
              key={run.id}
              className='flex min-w-0 flex-col gap-0.5 border-l-2 border-border py-0.5 pl-2 text-[11px]'
            >
              <div className='flex min-w-0 flex-wrap items-center gap-x-2'>
                <span className='font-medium'>Attempt {index + 1}</span>
                <span className='text-muted-foreground'>Revision {run.revision}</span>
                <StatusText {...runStatusLabels[run.status]} />
                <ConversationLink
                  conversation={view.conversations[run.destinationConversationId]}
                />
              </div>
              <div className='text-muted-foreground'>
                {run.startedAt
                  ? `Started ${formatTime({ value: run.startedAt }).text}`
                  : `Reserved ${formatTime({ value: run.createdAt }).text}`}
                {run.completedAt
                  ? ` · Ended ${formatTime({ value: run.completedAt }).text}`
                  : ''}
                {` · ${report ? 'Report submitted' : 'No report'}`}
                {delivery && delivery.attemptCount > 1
                  ? ` · Instructions delivery retried ${delivery.attemptCount - 1} time${delivery.attemptCount === 2 ? '' : 's'}`
                  : ''}
              </div>
              {run.failure ? (
                <div className='text-pretty text-destructive [overflow-wrap:anywhere]'>
                  {run.failure}
                </div>
              ) : null}
            </div>
          )
        })}
      </section>
      <section className='flex min-w-0 flex-col gap-1' data-testid='handoff-assignments'>
        <div className='text-xs font-semibold'>Assignments</div>
        {view.assignments.length === 0 ? (
          <p className='text-[11px] text-muted-foreground'>Not assigned yet.</p>
        ) : null}
        {view.assignments.map((assignment) => (
          <div key={assignment.id} className='flex min-w-0 flex-col text-[11px]'>
            <div className='flex min-w-0 items-center gap-2'>
              <ConversationLink
                conversation={view.conversations[assignment.conversationId]}
              />
              <span className='shrink-0 text-muted-foreground'>
                {assignment.endedAt ? 'Earlier' : 'Current'}
              </span>
            </div>
            <span className='text-muted-foreground'>
              Assigned {formatTime({ value: assignment.assignedAt }).text} by{' '}
              {
                describeActor({
                  actor: assignment.assignedBy,
                  conversations: view.conversations,
                }).label
              }
              {assignment.endedReason ? ` · ${assignment.endedReason}` : ''}
            </span>
          </div>
        ))}
      </section>
    </div>
  )
}
