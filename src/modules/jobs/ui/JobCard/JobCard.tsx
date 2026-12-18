import { PlayIcon } from 'lucide-react'

import type { JobSummary } from '../../../../schemas/job.schema'
import { cn } from '../../../../lib/utils'
import { Button } from '../../../../components/ui/button'
import { Card } from '../../../../components/ui/card'
import { Switch } from '../../../../components/ui/switch'
import { jobRunLine } from '../utils/jobRunLine/jobRunLine'

/**
 * One job in the grid: a header in its colour with its icon, the name and
 * switch, its description and how it has been running.
 */
export function JobCard(props: {
  job: JobSummary
  busy: boolean
  onOpen: () => void
  onToggle: (on: boolean) => void
  onRun?: () => void
}) {
  const { job } = props
  const added = job.state !== 'add'
  const canRun = added && job.kind === 'scheduled' && job.state !== 'settingUp'
  return (
    <Card className='gap-0 py-0 transition-colors hover:ring-foreground/20 motion-reduce:transition-none'>
      <button
        type='button'
        onClick={props.onOpen}
        aria-label={`Open ${job.name}`}
        className='relative h-20 w-full shrink-0 bg-muted text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
        style={job.color ? { backgroundColor: job.color } : undefined}
      >
        <span
          aria-hidden='true'
          className='absolute -bottom-5 left-4 flex size-11 items-center justify-center rounded-lg bg-card text-xl shadow-sm ring-1 ring-foreground/10'
        >
          {job.icon}
        </span>
      </button>
      <div className='flex flex-1 flex-col gap-2 px-4 pt-8 pb-4'>
        <div className='flex items-center justify-between gap-3'>
          <button
            type='button'
            onClick={props.onOpen}
            className='min-w-0 truncate text-left text-base font-medium outline-none hover:underline focus-visible:underline'
          >
            {job.name}
          </button>
          {added ? (
            <Switch
              checked={job.state === 'on' || job.state === 'settingUp'}
              disabled={props.busy}
              onCheckedChange={(on) => {
                if (on && job.habitChanged) {
                  props.onOpen()
                  return
                }
                props.onToggle(on)
              }}
              aria-label={`${job.name} on`}
            />
          ) : (
            <Button size='sm' variant='outline' onClick={props.onOpen}>
              Add
            </Button>
          )}
        </div>
        <p className='line-clamp-3 text-sm text-pretty text-muted-foreground'>
          {job.description}
        </p>
        <div className='mt-auto flex items-center justify-between gap-2 border-t border-border pt-3'>
          <p
            className={cn(
              'min-w-0 truncate text-xs text-muted-foreground',
              job.problem && 'text-destructive',
            )}
          >
            {jobRunLine({ job }).text}
          </p>
          {canRun && props.onRun ? (
            <Button
              size='sm'
              variant='ghost'
              className='h-6 shrink-0 px-2 text-xs'
              disabled={props.busy}
              onClick={props.onRun}
              aria-label={`Run ${job.name}`}
            >
              <PlayIcon data-icon='inline-start' className='size-3' />
              Run
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  )
}
