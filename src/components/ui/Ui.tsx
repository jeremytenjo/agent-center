import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import {
  BanIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  ClockIcon,
  EyeIcon,
  InboxIcon,
  LaptopIcon,
  Loader2Icon,
  PlayIcon,
  RotateCcwIcon,
  SmartphoneIcon,
  WifiOffIcon,
} from 'lucide-react'

import type { Finding } from '../../schemas/finding.schema'
import { isMacOnlyMessage } from '../../utils/api/api/api'
import { describeLoadError } from '../../utils/api/describeLoadError/describeLoadError'
import { gatewayScope } from '../../utils/host/host/gatewayScope'

import { Alert, AlertDescription, AlertTitle } from './alert'
import { Badge as ShadcnBadge } from './badge'
import { Button } from './button'
import { Card, CardAction, CardContent, CardHeader } from './card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from './empty'
import { Progress } from './progress'
import { ErrorFixLinks } from './ErrorFixLinks/ErrorFixLinks'

type BadgeVariant =
  | 'default'
  | 'secondary'
  | 'destructive'
  | 'outline'
  | 'ghost'
  | 'link'
  | 'success'
  | 'warning'
  | 'info'
  | 'review'

export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info' | 'accent' | 'review'

const TONE_VARIANT: Record<Tone, BadgeVariant> = {
  neutral: 'secondary',
  good: 'success',
  warn: 'warning',
  bad: 'destructive',
  info: 'info',
  accent: 'default',
  review: 'review',
}

export function Badge(props: {
  tone?: Tone
  title?: string
  className?: string
  children: ReactNode
}) {
  return (
    <ShadcnBadge
      variant={TONE_VARIANT[props.tone ?? 'neutral']}
      title={props.title}
      className={props.className}
    >
      {props.children}
    </ShadcnBadge>
  )
}

function featureStatusTone(status: string): Tone {
  if (status === 'archived') return 'neutral'
  if (status === 'completed') return 'good'
  if (status === 'verified') return 'warn'
  if (status === 'in_progress') return 'info'
  if (status === 'review') return 'warn'
  if (status === 'ready') return 'review'
  return 'neutral'
}

export function formatStatusLabel(status: string): string {
  const label = status.replaceAll('_', ' ')
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`
}

export function StatusBadge(props: { status: string; className?: string }) {
  return (
    <Badge
      tone={featureStatusTone(props.status)}
      className={props.className}
      title={
        props.status === 'verified'
          ? 'Commit and verify the implementation, then merge its verified revision into local main. Check feature status for details.'
          : undefined
      }
    >
      {props.status === 'verified'
        ? 'Verified, awaiting merge'
        : formatStatusLabel(props.status)}
    </Badge>
  )
}

export function TaskStatusBadge(props: { status: string }) {
  const tone: Tone =
    props.status === 'verified'
      ? 'good'
      : props.status === 'implemented'
        ? 'review'
        : props.status === 'ready'
          ? 'accent'
          : props.status === 'blocked'
            ? 'bad'
            : props.status === 'changes_required'
              ? 'warn'
              : props.status === 'in_progress' || props.status === 'in_review'
                ? 'info'
                : 'neutral'
  const icons: Record<string, typeof CheckIcon> = {
    todo: CircleDashedIcon,
    ready: ClockIcon,
    in_progress: PlayIcon,
    implemented: CheckIcon,
    in_review: EyeIcon,
    verified: CircleCheckIcon,
    blocked: BanIcon,
    changes_required: RotateCcwIcon,
  }
  const Icon = icons[props.status] ?? CircleDashedIcon
  return (
    <Badge tone={tone}>
      <Icon aria-hidden='true' />
      {props.status === 'implemented'
        ? 'Implemented, ready for review'
        : formatStatusLabel(props.status)}
    </Badge>
  )
}

export function EvaluationStatusBadge(props: { status: string }) {
  const tone: Tone =
    props.status === 'pass' || props.status === 'achieved'
      ? 'good'
      : props.status === 'fail' || props.status === 'not_achieved'
        ? 'bad'
        : props.status === 'partial' || props.status === 'inconclusive'
          ? 'warn'
          : props.status === 'blocked'
            ? 'bad'
            : 'neutral'
  return <Badge tone={tone}>{formatStatusLabel(props.status)}</Badge>
}

export function ProgressBar(props: {
  value: number
  label?: string
  ariaLabel?: string
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', props.className)}>
      {props.label ? (
        <div className='flex items-center justify-between text-xs text-muted-foreground'>
          <span>{props.label}</span>
          <span className='tabular-nums'>{props.value}%</span>
        </div>
      ) : null}
      <Progress
        value={props.value}
        aria-label={props.ariaLabel ?? props.label ?? 'Progress'}
        className='h-2'
      />
    </div>
  )
}

export function Metric(props: { label: string; value: ReactNode; hint?: string }) {
  return (
    <Card size='sm' className='bg-card/70'>
      <CardContent className='flex flex-col gap-1'>
        <div className='text-2xl font-medium tracking-tight tabular-nums'>
          {props.value}
        </div>
        <div className='text-xs text-muted-foreground'>{props.label}</div>
        {props.hint ? (
          <div className='text-xs text-muted-foreground'>{props.hint}</div>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function Stat(props: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className='flex h-8 min-w-0 flex-col justify-center'>
      <div className='text-sm font-medium leading-none tracking-tight tabular-nums'>
        {props.value}
      </div>
      <div className='mt-1 text-[10px] leading-none text-muted-foreground'>
        {props.label}
      </div>
      {props.hint ? (
        <div className='mt-1 text-[10px] leading-none text-muted-foreground/70'>
          {props.hint}
        </div>
      ) : null}
    </div>
  )
}

export function Section(props: {
  id?: string
  title: string
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <Card id={props.id} className={cn('gap-0', props.className)}>
      <CardHeader className='pb-3'>
        <h2
          data-slot='card-title'
          className='font-heading text-sm leading-snug font-medium tracking-tight text-balance'
        >
          {props.title}
        </h2>
        {props.action ? <CardAction>{props.action}</CardAction> : null}
      </CardHeader>
      <CardContent>{props.children}</CardContent>
    </Card>
  )
}

export function EmptyState(props: {
  title: string
  body?: string
  action?: ReactNode
  icon?: ReactNode
  className?: string
}) {
  return (
    <Empty className={cn('min-h-72 border border-border bg-card/40', props.className)}>
      <EmptyHeader>
        <EmptyMedia variant='icon'>{props.icon ?? <InboxIcon />}</EmptyMedia>
        <EmptyTitle>{props.title}</EmptyTitle>
        {props.body ? <EmptyDescription>{props.body}</EmptyDescription> : null}
      </EmptyHeader>
      {props.action ? <EmptyContent>{props.action}</EmptyContent> : null}
    </Empty>
  )
}

/**
 * Shown when the phone gateway refuses an action that only the Mac can do,
 * instead of the raw error text. Check with `isMacOnlyError` or
 * `isMacOnlyMessage` from `utils/api`.
 */
export function MacOnlyNotice(props: {
  /** What the person tried, for the title ("Committing", "Shutting down"). */
  action?: string
  className?: string
  compact?: boolean
}) {
  return (
    <div
      role='status'
      aria-live='polite'
      className={cn(
        'flex flex-col items-center gap-4 rounded-xl border border-primary/30 bg-primary/5 p-6 text-center',
        'animate-in duration-300 fade-in-0 zoom-in-95 slide-in-from-bottom-2 motion-reduce:animate-none',
        props.compact && 'flex-row gap-3 p-3 text-left',
        props.className,
      )}
    >
      <div
        aria-hidden
        className={cn(
          'flex shrink-0 items-center gap-1.5 rounded-full border border-primary/30 bg-background px-3 py-2 text-primary',
          props.compact && 'px-2 py-1.5',
        )}
      >
        <SmartphoneIcon
          className={cn('size-4 opacity-60', props.compact && 'size-3.5')}
        />
        <span className='flex gap-0.5'>
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              className='size-1 animate-pulse rounded-full bg-primary motion-reduce:animate-none'
              style={{ animationDelay: `${dot * 200}ms` }}
            />
          ))}
        </span>
        <LaptopIcon className={cn('size-5', props.compact && 'size-4')} />
      </div>
      <div className='flex min-w-0 flex-col gap-1'>
        <p className='font-heading text-sm font-medium tracking-tight text-balance text-foreground'>
          {props.action
            ? `${props.action} happens on your Mac`
            : 'Finish this on your Mac'}
        </p>
        <p className='text-xs text-pretty text-muted-foreground'>
          Agent Center keeps this one on the computer it runs on. Open it there to
          continue. Everything else works right here.
        </p>
      </div>
    </div>
  )
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

// Long enough that a retry which fails at once still reads as an attempt.
const minimumRetryMs = 600

export function ErrorState(props: {
  message: string
  onRetry?: () => void | Promise<unknown>
  /** Replaces the computed title, for a screen that knows what failed. */
  title?: string
}) {
  const online = useOnline()
  const description = describeLoadError({
    message: props.message,
    online,
    phone: gatewayScope() !== null,
  })
  const [retrying, setRetrying] = useState(false)
  const mounted = useRef(true)
  useEffect(
    () => () => {
      mounted.current = false
    },
    [],
  )

  const retry = async () => {
    if (!props.onRetry || retrying) return
    setRetrying(true)
    try {
      await Promise.all([
        Promise.resolve(props.onRetry()).catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, minimumRetryMs)),
      ])
    } finally {
      if (mounted.current) setRetrying(false)
    }
  }

  // Coming back online is the moment a network failure can succeed.
  const wasOnline = useRef(online)
  useEffect(() => {
    if (online && !wasOnline.current) void retry()
    wasOnline.current = online
    // retry reads the latest props each render; only a change in online matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online])

  if (isMacOnlyMessage(props.message)) return <MacOnlyNotice className='my-6' />
  const network = description.kind === 'offline' || description.kind === 'unreachable'
  return (
    <Alert variant='destructive' className='my-6' aria-live='assertive'>
      {network ? <WifiOffIcon /> : <CircleAlertIcon />}
      <AlertTitle>{props.title ?? description.title}</AlertTitle>
      <AlertDescription>
        <div className='flex flex-col gap-3'>
          <p className='text-pretty'>{description.body}</p>
          <ErrorFixLinks message={props.message} />
          {props.onRetry ? (
            <Button
              variant='outline'
              size='sm'
              className='w-fit'
              disabled={retrying}
              onClick={() => void retry()}
            >
              {retrying ? (
                <Loader2Icon className='animate-spin motion-reduce:animate-none' />
              ) : (
                <RotateCcwIcon />
              )}
              {retrying ? 'Trying again…' : 'Try again'}
            </Button>
          ) : null}
          {description.details ? (
            <Collapsible>
              <CollapsibleTrigger className='group/details flex w-fit items-center gap-1 text-xs opacity-80 hover:opacity-100'>
                <ChevronRightIcon className='size-3 transition-transform group-data-[state=open]/details:rotate-90 motion-reduce:transition-none' />
                Details
              </CollapsibleTrigger>
              <CollapsibleContent>
                <code className='mt-1 block font-mono text-xs break-words opacity-80'>
                  {description.details}
                </code>
              </CollapsibleContent>
            </Collapsible>
          ) : null}
        </div>
      </AlertDescription>
    </Alert>
  )
}

export function FindingsList(props: {
  findings: Finding[]
  limit?: number
  empty?: string
}) {
  const findings = props.limit ? props.findings.slice(0, props.limit) : props.findings
  if (findings.length === 0) {
    return (
      <p className='text-sm text-muted-foreground'>{props.empty ?? 'No findings.'}</p>
    )
  }
  return (
    <div className='flex flex-col gap-2'>
      {findings.map((finding, index) => (
        <Alert
          key={`${finding.code}-${finding.entityId ?? ''}-${index}`}
          variant={finding.severity === 'error' ? 'destructive' : 'default'}
          className={cn(
            'py-2.5',
            finding.severity === 'warning' && 'border-warning/25 bg-warning/5',
            finding.severity === 'info' && 'border-info/25 bg-info/5',
          )}
        >
          <AlertTitle className='flex flex-wrap items-center gap-2 text-xs font-medium'>
            <span>
              {finding.severity.toUpperCase()} · {finding.code}
            </span>
            {finding.entityId ? (
              <ShadcnBadge variant='outline'>{finding.entityId}</ShadcnBadge>
            ) : null}
          </AlertTitle>
          <AlertDescription className='text-foreground'>
            {finding.message}
            {finding.hint ? (
              <span className='mt-1 block text-xs text-muted-foreground'>
                {finding.hint}
              </span>
            ) : null}
          </AlertDescription>
        </Alert>
      ))}
    </div>
  )
}
