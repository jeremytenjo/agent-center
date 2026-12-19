import { RefreshCwIcon } from 'lucide-react'
import { cn } from 'cn'
import { Badge } from '../../../components/ui/Ui'
import { Button } from '../../../components/ui/button'
import {
  effectiveUsageWindows,
  formatResetCountdown,
  usageWindowLabel,
  visibleUsageWindows,
} from '../../../components/ProviderUsageStatus/utils/providerUsageDisplay'
import type { AgentModelSummary } from '../../../schemas/agentModel.schema'
import { useNow } from '../../../hooks/useNow/useNow'
import { useProviderUsage } from '../../../hooks/useProviderUsage/useProviderUsage'

export function ModelStatus(props: { model: AgentModelSummary }) {
  if (!props.model.enabled) return <Badge tone='neutral'>Hidden</Badge>
  if (!props.model.commandAvailable) return <Badge tone='warn'>CLI not found</Badge>
  if (props.model.auth.type === 'api-key' && !props.model.hasApiKey)
    return <Badge tone='warn'>Needs API key</Badge>
  if (
    (props.model.runtime === 'codex' || props.model.runtime === 'claude') &&
    props.model.auth.type === 'cli' &&
    props.model.signedIn === false
  )
    return <Badge tone='warn'>Sign-in required</Badge>
  return <Badge tone='good'>Ready</Badge>
}

export const LOW_USAGE_THRESHOLD = 30

export function ProviderUsageDisplay(props: { model: AgentModelSummary }) {
  const { now } = useNow()
  const { usage, error, isLoading, supported, refresh } = useProviderUsage({
    model: props.model,
  })
  if (!supported) return null
  const effective =
    usage?.kind === 'limits' ? effectiveUsageWindows({ windows: usage.windows }) : null
  const visibleWindows = effective ? visibleUsageWindows(effective).windows : []
  return (
    <div
      className='@container rounded-xl bg-secondary/50 px-4 py-3.5'
      aria-label={`${props.model.providerName} usage`}
    >
      <div className='flex items-center justify-between gap-3'>
        <h3 className='text-xs font-medium text-foreground/75'>
          {usage?.kind === 'balance' ? 'Available balance' : 'Usage limits'}
        </h3>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          className='size-6 text-foreground/70 hover:text-foreground'
          aria-label={`Refresh ${props.model.providerName} usage`}
          title='Refresh usage'
          onClick={() => refresh()}
        >
          <RefreshCwIcon className='size-3.5' />
        </Button>
      </div>
      {isLoading ? (
        <p className='mt-2 text-xs text-foreground/70'>Loading…</p>
      ) : error ? (
        <p className='mt-2 text-xs text-foreground/70'>Usage unavailable</p>
      ) : usage?.kind === 'balance' ? (
        <div className='mt-2 flex flex-wrap gap-5'>
          {usage.balances.map((balance) => (
            <p key={balance.currency} className='text-base font-semibold tabular-nums'>
              {balance.total}{' '}
              <span className='text-xs font-normal text-foreground/70'>
                {balance.currency}
              </span>
            </p>
          ))}
        </div>
      ) : usage?.kind === 'limits' ? (
        <div className='mt-3 grid grid-cols-1 gap-4 @[560px]:grid-cols-2'>
          {visibleWindows.map((window) => {
            const { label } = usageWindowLabel({ minutes: window.minutes })
            const low = window.remaining <= LOW_USAGE_THRESHOLD || window.blockedByWeekly
            return (
              <div
                key={`${window.minutes}-${window.resetsAt}`}
                className='flex min-w-0 flex-col gap-2'
              >
                <div className='flex items-baseline justify-between gap-3'>
                  <span className='text-xs font-medium text-foreground/80'>{label}</span>
                  <span className='flex items-baseline gap-1 tabular-nums'>
                    <span
                      className={cn(
                        'text-base font-semibold',
                        low ? 'text-warning' : 'text-foreground',
                      )}
                    >
                      {window.remaining}%
                    </span>
                    <span
                      className={cn(
                        'text-xs font-normal',
                        low ? 'text-warning/85' : 'text-foreground/70',
                      )}
                    >
                      left
                    </span>
                  </span>
                </div>
                <div
                  className='h-2 overflow-hidden rounded-full bg-background/80'
                  role='progressbar'
                  aria-label={`${label} usage remaining`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={window.remaining}
                >
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width]',
                      low ? 'bg-warning' : 'bg-foreground/75',
                    )}
                    style={{ width: `${window.remaining}%` }}
                  />
                </div>
                {window.resetsAt ? (
                  <span
                    className='text-xs text-foreground/65'
                    title={new Date(window.resetsAt * 1000).toLocaleString()}
                  >
                    {`Resets in ${formatResetCountdown({ resetsAt: window.resetsAt, now })}`}
                    {window.blockedByWeekly ? ' · weekly limit reached' : ''}
                  </span>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
