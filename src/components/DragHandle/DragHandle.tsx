import { GripVerticalIcon } from 'lucide-react'
import { Button } from '../ui/button'
import { cn } from '../../lib/utils'

export function DragHandle(props: {
  label: string
  handleRef: (element: Element | null) => void
  disabled?: boolean
  className?: string
}) {
  return (
    <Button
      ref={props.handleRef}
      type='button'
      variant='ghost'
      size='icon-xs'
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled}
      className={cn(
        'shrink-0 touch-none cursor-grab text-muted-foreground active:cursor-grabbing',
        props.className,
      )}
    >
      <GripVerticalIcon aria-hidden='true' />
    </Button>
  )
}
