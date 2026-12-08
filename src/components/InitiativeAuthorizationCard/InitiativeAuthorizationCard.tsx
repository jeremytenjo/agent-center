import { useState } from 'react'
import useSWR from 'swr'

import type { Initiative, InitiativeScopeVersion } from '../../schemas/handoff.schema'
import { apiGet } from '../../utils/api'
import { Badge, formatStatusLabel, type Tone } from '../ui/Ui'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'

type ControlAction = 'authorize' | 'pause' | 'resume' | 'revoke' | 'cancel'

type InitiativeDetails = {
  initiative: Initiative
  scopeVersions: InitiativeScopeVersion[]
}

/** Statuses the card shows; closed and draft initiatives need no decision. */
const openStatuses = [
  'awaiting_authorization',
  'authorized',
  'active',
  'awaiting_decision',
  'paused',
]

const statusTone = (status: string): Tone =>
  status === 'awaiting_authorization' || status === 'awaiting_decision'
    ? 'warn'
    : status === 'paused'
      ? 'neutral'
      : 'info'

const actionsFor = (status: string): ControlAction[] =>
  status === 'awaiting_authorization'
    ? ['authorize', 'cancel']
    : status === 'paused'
      ? ['resume', 'revoke', 'cancel']
      : ['pause', 'revoke', 'cancel']

const actionLabel: Record<ControlAction, string> = {
  authorize: 'Authorize',
  pause: 'Pause',
  resume: 'Resume',
  revoke: 'Revoke',
  cancel: 'Cancel initiative',
}

function ScopeList(props: { title: string; items: string[] }) {
  if (!props.items.length) return null
  return (
    <div className='flex flex-col gap-1'>
      <div className='text-xs font-medium'>{props.title}</div>
      <ul className='flex list-disc flex-col gap-0.5 pl-4 text-xs text-muted-foreground'>
        {props.items.map((item, index) => (
          <li key={index} className='text-pretty'>
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}

function limitsText(props: { scope: InitiativeScopeVersion }): string {
  const { limits } = props.scope
  return [
    `${limits.maxConcurrentRuns} at a time`,
    `${limits.maxAttemptsPerHandoff} attempts per handoff`,
    `${limits.maxTotalAttempts} attempts in total`,
    `${limits.maxRevisionCycles} revision cycles`,
    limits.maxDurationMinutes ? `${limits.maxDurationMinutes} min per run` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

function InitiativeRow(props: { initiativeId: string }) {
  const details = useSWR<InitiativeDetails>(
    `/api/initiatives/${props.initiativeId}`,
    (path: string) => apiGet<InitiativeDetails>({ path }),
    { refreshInterval: 3000, shouldRetryOnError: false },
  )
  const [busy, setBusy] = useState<ControlAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scopeOpen, setScopeOpen] = useState(false)
  const control =
    typeof window === 'undefined'
      ? undefined
      : window.agentCenterDesktop?.controlInitiative
  const initiative = details.data?.initiative
  const scope = details.data?.scopeVersions.find(
    (version) => version.version === initiative?.currentScopeVersion,
  )
  if (!initiative || !scope || !openStatuses.includes(initiative.status)) return null

  const run = async (action: ControlAction): Promise<void> => {
    if (!control) return
    setBusy(action)
    setError(null)
    try {
      await control({
        action,
        initiativeId: initiative.id,
        ...(action === 'authorize' ? { expectedScopeVersion: scope.version } : {}),
      })
      await details.mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div
      className='flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs'
      data-testid='initiative-authorization-card'
    >
      <div className='flex min-w-0 items-start justify-between gap-2'>
        <div className='flex min-w-0 flex-col gap-0.5'>
          <div className='truncate text-sm font-medium'>{initiative.title}</div>
          <div className='line-clamp-2 text-pretty text-muted-foreground'>
            {initiative.objective}
          </div>
        </div>
        <Badge tone={statusTone(initiative.status)} className='shrink-0'>
          {formatStatusLabel(initiative.status)}
        </Badge>
      </div>
      <div className='line-clamp-2 text-pretty text-muted-foreground'>
        Scope v{scope.version}: {scope.scope}
      </div>
      <div className='text-muted-foreground'>{limitsText({ scope })}</div>
      {error ? (
        <p role='alert' className='text-destructive'>
          {error}
        </p>
      ) : null}
      <div className='flex flex-wrap items-center gap-1.5'>
        {control ? (
          actionsFor(initiative.status).map((action) => (
            <Button
              key={action}
              type='button'
              size='sm'
              variant={
                action === 'authorize' || action === 'resume' ? 'default' : 'outline'
              }
              disabled={busy !== null}
              onClick={() => void run(action)}
            >
              {busy === action ? `${actionLabel[action]}…` : actionLabel[action]}
            </Button>
          ))
        ) : (
          <span className='text-pretty text-muted-foreground'>
            Authorizing and controlling initiatives is available in the Agent Center
            desktop app.
          </span>
        )}
        <Button
          type='button'
          size='sm'
          variant='ghost'
          onClick={() => setScopeOpen(true)}
        >
          View complete scope
        </Button>
      </div>
      <Dialog open={scopeOpen} onOpenChange={setScopeOpen}>
        <DialogContent className='max-h-[80vh] overflow-y-auto sm:max-w-lg'>
          <DialogHeader>
            <DialogTitle className='text-balance'>{initiative.title}</DialogTitle>
            <DialogDescription className='text-pretty'>
              {initiative.objective}
            </DialogDescription>
          </DialogHeader>
          <div className='flex flex-col gap-3'>
            <div className='flex flex-col gap-1'>
              <div className='text-xs font-medium'>Scope (version {scope.version})</div>
              <p className='text-xs whitespace-pre-wrap text-muted-foreground'>
                {scope.scope}
              </p>
            </div>
            <ScopeList title='Requirements' items={scope.requirements} />
            <ScopeList title='Acceptance criteria' items={scope.acceptanceCriteria} />
            <ScopeList title='Constraints' items={scope.constraints} />
            <ScopeList title='Exclusions' items={scope.exclusions} />
            <div className='flex flex-col gap-1'>
              <div className='text-xs font-medium'>Limits</div>
              <p className='text-xs text-muted-foreground'>{limitsText({ scope })}</p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/**
 * The person's decisions about a Manager's initiatives, shown above the
 * composer: authorize a scope version, view it in full, and pause, resume,
 * revoke, or cancel. Rendered from initiative state, not from a message, so
 * nothing writes into the thread while the Manager is working. The actions
 * run only through the desktop host.
 */
export function InitiativeAuthorizationCard(props: { managerConversationId: string }) {
  const list = useSWR<{ initiatives: Initiative[] }>(
    `/api/initiatives?managerConversationId=${encodeURIComponent(props.managerConversationId)}&limit=20`,
    (path: string) => apiGet<{ initiatives: Initiative[] }>({ path }),
    { refreshInterval: 3000, shouldRetryOnError: false },
  )
  const open = (list.data?.initiatives ?? []).filter((initiative) =>
    openStatuses.includes(initiative.status),
  )
  if (!open.length) return null
  return (
    <div className='flex max-h-[40%] min-h-0 shrink-0 flex-col gap-2 overflow-y-auto'>
      {open.map((initiative) => (
        <InitiativeRow key={initiative.id} initiativeId={initiative.id} />
      ))}
    </div>
  )
}
