import { PinIcon } from 'lucide-react'

export function PinStateIcon(props: {
  pinned: boolean
  className?: string
  label?: string
}) {
  return (
    <PinIcon
      className={props.className}
      fill={props.pinned ? 'currentColor' : 'none'}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : true}
    />
  )
}
