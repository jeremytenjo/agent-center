import { CircleAlertIcon } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../../components/ui/card'
import { ErrorMessage } from '../../../components/ui/ErrorMessage/ErrorMessage'
import { Badge } from '../../../components/ui/Ui'
import { cn } from 'cn'
import type { PendingAction } from '../../../schemas/pendingAction.schema'
import { AUTONOMY_LABELS, type AutonomyKind } from '../../../schemas/autonomy.schema'
import {
  usePendingActions,
  type PendingActionBusy,
} from './usePendingActions/usePendingActions'

const isAutonomyKind = (
  action: PendingAction,
): action is PendingAction & { kind: AutonomyKind } => action.kind !== 'unblock'

function PendingActionRow(props: {
  action: PendingAction
  busy: PendingActionBusy | null
  disabled: boolean
  onRespond: (choice: 'approve' | 'reject' | 'delegate') => void
  onAlways: () => void
}) {
  const { action, busy } = props
  const mine = busy?.actionId === action.id
  const label = isAutonomyKind(action) ? AUTONOMY_LABELS[action.kind] : 'Unblock task'
  return (
    <li className='flex flex-col gap-1.5 rounded-md border border-border/60 p-2'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <span className='text-xs font-medium text-pretty'>{action.title}</span>
        <Badge tone={action.delegated ? 'review' : 'warn'}>
          {action.delegated ? 'Agent deciding' : label}
        </Badge>
      </div>
      {action.description ? (
        <p className='max-h-24 overflow-y-auto whitespace-pre-line text-xs text-muted-foreground text-pretty'>
          {action.description}
        </p>
      ) : null}
      {action.agentDecides && action.kind !== 'unblock' ? (
        <p className='text-[11px] text-muted-foreground'>
          Agents decide this in this project; you can still answer it yourself.
        </p>
      ) : null}
      <div className='flex flex-wrap gap-1.5'>
        <Button
          type='button'
          size='sm'
          variant='success'
          disabled={props.disabled}
          onClick={() => props.onRespond('approve')}
        >
          {mine && busy?.choice === 'approve' ? 'Working…' : action.approveLabel}
        </Button>
        {action.rejectLabel ? (
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={props.disabled}
            onClick={() => props.onRespond('reject')}
          >
            {mine && busy?.choice === 'reject' ? 'Working…' : action.rejectLabel}
          </Button>
        ) : null}
        {action.canDelegate && !action.delegated ? (
          <>
            <Button
              type='button'
              size='sm'
              variant='outline'
              disabled={props.disabled}
              onClick={() => props.onRespond('delegate')}
            >
              {mine && busy?.choice === 'delegate' ? 'Handing over…' : 'Let agent decide'}
            </Button>
            <Button
              type='button'
              size='sm'
              variant='ghost'
              disabled={props.disabled}
              onClick={props.onAlways}
            >
              {mine && busy?.choice === 'always' ? 'Saving…' : `Always let agents decide`}
            </Button>
          </>
        ) : null}
      </div>
    </li>
  )
}

/**
 * What the feature is waiting on (approvals, decisions, scope requests,
 * blocked tasks), with buttons to answer each one or hand it to the agent.
 * Merges are answered in the merge review panel beside it.
 */
export function PendingActionsPanel(props: {
  featureId: string
  agentId: string
  className?: string
}) {
  const pending = usePendingActions(props)
  const actions = pending.actions.filter((action) => action.kind !== 'merge')
  if (!actions.length && !pending.notice && !pending.actionError) return null
  return (
    <Card className={cn('shrink-0 border-border/70 bg-card/60', props.className)}>
      <CardHeader className='p-3 pb-2'>
        <span className='flex items-center gap-1.5 text-sm font-medium'>
          <CircleAlertIcon
            aria-hidden='true'
            className='size-3.5 text-muted-foreground'
          />
          {actions.length ? 'Waiting on you' : 'Answered'}
        </span>
      </CardHeader>
      <CardContent className='flex flex-col gap-2 p-3 pt-0'>
        {actions.length ? (
          <ul aria-label='Pending actions' className='flex flex-col gap-2'>
            {actions.map((action) => (
              <PendingActionRow
                key={action.id}
                action={action}
                busy={pending.busy}
                disabled={pending.busy !== null || !pending.reviewer}
                onRespond={(choice) => void pending.respond(action, choice)}
                onAlways={() => {
                  if (isAutonomyKind(action)) void pending.alwaysLetAgents(action)
                }}
              />
            ))}
          </ul>
        ) : null}
        {!pending.reviewer ? (
          <p className='text-xs text-muted-foreground'>
            Set a git user.name or user.email to answer these.
          </p>
        ) : null}
        {pending.actionError ? (
          <ErrorMessage size='sm' message={pending.actionError} />
        ) : null}
        {pending.notice ? (
          <p role='status' className='text-xs text-success text-pretty'>
            {pending.notice}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
