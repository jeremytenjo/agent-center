import {
  CheckIcon,
  CircleIcon,
  ClockIcon,
  LoaderIcon,
  MinusIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react'

import { cn } from 'cn'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Card, CardContent } from '../../../../components/ui/card'
import { Progress } from '../../../../components/ui/progress'
import type {
  ProjectInitProgress as Progressing,
  ProjectInitStepStatus,
} from '../../../../utils/project/projectInitialization/projectInitialization'

const STATUS_ICON: Record<ProjectInitStepStatus, typeof CheckIcon> = {
  pending: CircleIcon,
  running: LoaderIcon,
  done: CheckIcon,
  waiting: ClockIcon,
  skipped: MinusIcon,
  warning: TriangleAlertIcon,
  failed: XIcon,
}

const STATUS_TONE: Record<ProjectInitStepStatus, string> = {
  pending: 'text-muted-foreground/50',
  running: 'text-foreground motion-safe:animate-spin',
  done: 'text-success',
  waiting: 'text-muted-foreground',
  skipped: 'text-muted-foreground',
  warning: 'text-warning',
  failed: 'text-destructive',
}

/** Compact list of the steps run while a project is added or created. */
export function ProjectInitProgress(props: {
  progress: Progressing
  onDismiss: () => void
}) {
  const { steps } = props.progress
  const settled = steps.filter(
    (step) => step.status !== 'pending' && step.status !== 'running',
  ).length
  const create = props.progress.flow === 'create'
  const verb = props.progress.error
    ? create
      ? 'Could not create'
      : 'Could not add'
    : props.progress.finished
      ? create
        ? 'Created'
        : 'Added'
      : create
        ? 'Creating'
        : 'Adding'
  const title = `${verb} ${props.progress.projectName}`
  return (
    <Card className='max-w-md gap-0 py-0'>
      <CardContent className='flex flex-col gap-3 p-4'>
        <div className='flex items-center justify-between gap-3'>
          <p className='truncate text-sm font-medium'>{title}</p>
          {props.progress.finished ? (
            <Button variant='ghost' size='sm' onClick={props.onDismiss}>
              Dismiss
            </Button>
          ) : (
            <span className='shrink-0 text-xs text-muted-foreground tabular-nums'>
              {settled} of {steps.length}
            </span>
          )}
        </div>
        {props.progress.error && !steps.some((step) => step.status === 'failed') ? (
          <ErrorMessage message={props.progress.error} />
        ) : null}
        <Progress
          value={(settled / Math.max(steps.length, 1)) * 100}
          aria-label={`${title}: ${settled} of ${steps.length} steps`}
        />
        <ol className='flex flex-col gap-1.5' aria-live='polite'>
          {steps.map((step) => {
            const Icon = STATUS_ICON[step.status]
            return (
              <li key={step.id} className='flex min-w-0 items-start gap-2 text-sm'>
                <Icon
                  aria-hidden='true'
                  className={cn('mt-0.5 size-3.5 shrink-0', STATUS_TONE[step.status])}
                />
                <span className='sr-only'>{step.status}:</span>
                <span
                  className={cn(
                    'shrink-0',
                    step.status === 'pending' && 'text-muted-foreground',
                  )}
                >
                  {step.label}
                </span>
                {step.detail ? (
                  <span
                    className='min-w-0 truncate text-muted-foreground'
                    title={step.detail}
                  >
                    {step.detail}
                  </span>
                ) : null}
              </li>
            )
          })}
        </ol>
      </CardContent>
    </Card>
  )
}
