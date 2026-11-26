import { CheckIcon, LoaderIcon, MinusIcon, TriangleAlertIcon, XIcon } from 'lucide-react'

import { cn } from '../../lib/utils'

export type PreviewCheckStepState = 'running' | 'done' | 'info' | 'warning' | 'failed'

export type PreviewCheckStep = {
  id: string
  text: string
  state: PreviewCheckStepState
}

const ICON: Record<PreviewCheckStepState, typeof CheckIcon> = {
  running: LoaderIcon,
  done: CheckIcon,
  info: MinusIcon,
  warning: TriangleAlertIcon,
  failed: XIcon,
}

const ICON_TONE: Record<PreviewCheckStepState, string | undefined> = {
  running: 'text-foreground motion-safe:animate-spin',
  done: 'text-success',
  info: undefined,
  warning: 'text-warning',
  failed: 'text-destructive',
}

const TEXT_TONE: Record<PreviewCheckStepState, string | undefined> = {
  running: 'text-foreground',
  done: undefined,
  info: undefined,
  warning: 'text-warning',
  failed: 'text-destructive',
}

/**
 * A mini terminal under "Checking project preview…": the checks the preview
 * panel is running, then the latest lines the preview terminal printed.
 */
export function PreviewCheckLog(props: { steps: PreviewCheckStep[]; output: string[] }) {
  return (
    <div
      role='log'
      aria-label='Preview check progress'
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
        <div className='mt-2 flex flex-col border-t pt-2'>
          {props.output.map((line, index) => (
            <span key={index} className='block truncate'>
              {line}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}
