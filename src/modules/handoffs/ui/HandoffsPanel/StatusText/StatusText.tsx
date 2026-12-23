import { cn } from 'cn'
import type { Tone } from '../../../../../components/ui/Ui'

const dot: Record<Tone, string> = {
  neutral: 'bg-muted-foreground/50',
  good: 'bg-success',
  warn: 'bg-warning',
  bad: 'bg-destructive',
  info: 'bg-info',
  accent: 'bg-primary',
  review: 'bg-review',
}

/** A status as text with a small colored dot; the color supplements the words. */
export function StatusText(props: { label: string; tone: Tone; className?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', props.className)}>
      <span
        aria-hidden
        className={cn('size-1.5 shrink-0 rounded-full', dot[props.tone])}
      />
      <span className='truncate'>{props.label}</span>
    </span>
  )
}
