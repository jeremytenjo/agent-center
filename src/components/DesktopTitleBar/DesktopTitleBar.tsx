import { useEffect, useState } from 'react'
import { PinIcon } from 'lucide-react'

import { Button } from '../ui/button'

export function DesktopTitleBar() {
  const [pinned, setPinned] = useState(false)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    void window.agentCenterDesktop?.isAlwaysOnTop().then(setPinned).catch(() => undefined)
  }, [])

  const toggle = async (): Promise<void> => {
    if (!window.agentCenterDesktop || pending) return
    setPending(true)
    try {
      setPinned(await window.agentCenterDesktop.toggleAlwaysOnTop())
    } finally {
      setPending(false)
    }
  }

  return (
    <div className='flex h-8 shrink-0 items-center gap-2 border-b border-border bg-muted pl-20 pr-2 [app-region:drag]'>
      <span className='text-sm font-medium text-muted-foreground'>Agent Center</span>
      <Button
        type='button'
        variant='titlebar'
        size='icon-xs'
        className='ml-auto [app-region:no-drag]'
        aria-label='Keep window on top'
        aria-pressed={pinned}
        title={pinned ? 'Unpin window' : 'Keep window on top'}
        disabled={pending}
        onClick={() => void toggle().catch(() => undefined)}
      >
        <PinIcon className='size-4' fill={pinned ? 'currentColor' : 'none'} />
      </Button>
    </div>
  )
}
