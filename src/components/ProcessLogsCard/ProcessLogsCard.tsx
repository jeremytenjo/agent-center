import type { ReactNode } from 'react'
import { CheckIcon, LoaderIcon, MinusIcon, TriangleAlertIcon, XIcon } from 'lucide-react'

import { cn } from '../../lib/utils'

export type ProcessLogStepState = 'running' | 'done' | 'info' | 'warning' | 'failed'

export type ProcessLogStep = {
  id: string
  text: string
  state: ProcessLogStepState
}

const ICON: Record<ProcessLogStepState, typeof CheckIcon> = {
  running: LoaderIcon,
  done: CheckIcon,
  info: MinusIcon,
  warning: TriangleAlertIcon,
  failed: XIcon,
}

const ICON_TONE: Record<ProcessLogStepState, string | undefined> = {
  running: 'text-foreground motion-safe:animate-spin',
  done: 'text-success',
  info: undefined,
  warning: 'text-warning',
  failed: 'text-destructive',
}

const TEXT_TONE: Record<ProcessLogStepState, string | undefined> = {
  running: 'text-foreground',
  done: undefined,
  info: undefined,
  warning: 'text-warning',
  failed: 'text-destructive',
}

/**
 * A mini terminal for a running process: the steps it is working through, then
 * the latest lines it printed.
 */
export function ProcessLogsCard(props: {
  label: string
  steps: ProcessLogStep[]
  output: string[]
  hint?: ReactNode
  actions?: ReactNode
}) {
  const hasBody = props.steps.length > 0 || props.output.length > 0
  const hasFooter = Boolean(props.hint || props.actions)
  if (!hasBody && !hasFooter) return null
  return (
    <div
      role='log'
      aria-label={props.label}
      aria-live='polite'
      className='flex w-full max-w-2xl flex-col gap-0.5 overflow-hidden rounded-md border bg-muted/30 p-3 text-left font-mono text-xs leading-5 text-muted-foreground'
    >
      {props.steps.map((step) => {
        const Icon = ICON[step.state]
        return (
          <div key={step.id} className='flex min-w-0 items-center gap-2'>
            <Icon
              aria-hidden='true'
              className={cn('size-3 shrink-0', ICON_TONE[step.state])}
            />
            {step.state === 'warning' || step.state === 'failed' ? (
              <span className='sr-only'>{step.state}:</span>
            ) : null}
            <span className={cn('truncate', TEXT_TONE[step.state])} title={step.text}>
              {step.text}
            </span>
          </div>
        )
      })}
      {props.output.length > 0 ? (
        <div
          className={cn(
            'flex max-h-64 flex-col overflow-y-auto',
            props.steps.length > 0 && 'mt-2 border-t pt-2',
          )}
        >
          {props.output.map((line, index) => (
            <span key={index} className='block whitespace-pre-wrap break-words'>
              {line}
            </span>
          ))}
        </div>
      ) : null}
      {hasFooter ? (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 font-sans',
            hasBody && 'mt-2 border-t pt-2.5',
          )}
        >
          {props.hint ? (
            <p className='text-xs text-pretty text-muted-foreground'>{props.hint}</p>
          ) : null}
          {props.actions ? (
            <div className='ml-auto flex flex-wrap items-center gap-2'>
              {props.actions}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
