import { CircleCheckIcon } from 'lucide-react'

/** Marks a publishing destination card whose account or channel is connected. */
export function ConnectedCheck() {
  return (
    <CircleCheckIcon
      role='img'
      aria-label='Connected'
      className='size-4 shrink-0 text-success'
    />
  )
}
