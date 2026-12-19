import { ChevronRightIcon } from 'lucide-react'

import { openAgentRail } from '../../hooks/useAgentRailOpen/useAgentRailOpen'

/**
 * Half-round tab on the window's left edge that brings back a hidden agents
 * rail. Render it only while the rail is closed.
 */
export function AgentRailRevealHandle() {
  return (
    <button
      type='button'
      aria-label='Show the agent sidebar'
      title='Show the agent sidebar'
      onClick={openAgentRail}
      className='fixed top-1/2 left-0 z-30 flex size-10 -translate-x-1/2 -translate-y-1/2 items-center justify-end rounded-full border border-border bg-background pr-1.5 text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
    >
      <ChevronRightIcon aria-hidden='true' className='size-4' />
    </button>
  )
}
