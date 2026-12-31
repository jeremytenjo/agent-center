import { CalendarClockIcon } from 'lucide-react'

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../../../components/ui/empty'

/**
 * The Scheduled view of the agents rail while the project has no scheduled
 * conversations: where scheduled work comes from.
 */
export function ScheduledAgentsEmpty() {
  return (
    <Empty className='py-8'>
      <EmptyHeader>
        <EmptyMedia variant='icon'>
          <CalendarClockIcon />
        </EmptyMedia>
        <EmptyTitle>No scheduled agents</EmptyTitle>
        <EmptyDescription className='text-pretty'>
          Create one with New Agent and the Scheduled agent type, or schedule posts with
          the Content Studio scheduler.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
