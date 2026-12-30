import { useId, type ReactNode } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { cn } from 'cn'

import { Button } from '../button'

/**
 * A back arrow and the view's title as one button, so the title goes back too.
 * Its accessible name is `<backLabel>: <title>`. Pass `heading` to render the
 * button inside that heading element, which is named by the title alone; style
 * the title with `titleClassName`.
 */
export function BackTitleButton(props: {
  /** What going back does, such as "Back to posts". */
  backLabel: string
  title: ReactNode
  onBack: () => void
  heading?: 'h1' | 'h2' | 'h3'
  disabled?: boolean
  className?: string
  titleClassName?: string
}) {
  const titleId = useId()
  const Heading = props.heading
  const button = (
    <Button
      type='button'
      variant='ghost'
      size='sm'
      title={props.backLabel}
      disabled={props.disabled}
      onClick={props.onBack}
      className={cn(
        !Heading && '-ml-2',
        'h-auto min-w-0 max-w-full shrink justify-start gap-1.5 px-2 py-1 text-left',
        props.className,
      )}
    >
      <ArrowLeftIcon aria-hidden='true' className='size-4 shrink-0' />
      <span className='sr-only'>{props.backLabel}: </span>
      <span id={titleId} className={cn('min-w-0 truncate', props.titleClassName)}>
        {props.title}
      </span>
    </Button>
  )
  return Heading ? (
    <Heading aria-labelledby={titleId} className='-ml-2 flex min-w-0'>
      {button}
    </Heading>
  ) : (
    button
  )
}
