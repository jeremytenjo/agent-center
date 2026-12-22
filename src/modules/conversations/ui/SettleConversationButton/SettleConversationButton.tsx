import { CheckIcon, LoaderIcon, Undo2Icon } from 'lucide-react'

import { Button } from '@agent-center/components/ui/button'

/** Header button to settle or un-settle an open conversation. */
export function SettleConversationButton(props: {
  settled: boolean
  settling: boolean
  onClick: () => void
}) {
  const label = props.settled ? 'Un-settle conversation' : 'Settle conversation'
  return (
    <Button
      type='button'
      variant='outline'
      size='icon-sm'
      className='shrink-0'
      aria-label={label}
      title={label}
      disabled={props.settling}
      aria-busy={props.settling}
      onClick={props.onClick}
    >
      {props.settling ? (
        <LoaderIcon className='motion-safe:animate-spin' />
      ) : props.settled ? (
        <Undo2Icon />
      ) : (
        <CheckIcon />
      )}
    </Button>
  )
}
