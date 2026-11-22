import { useEffect, useState } from 'react'
import { PinIcon } from 'lucide-react'
import useSWR from 'swr'

import { useHashRoute } from '../../hooks/useHashRoute'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { apiGet } from '../../utils/api'
import { Breadcrumbs, type BreadcrumbItem } from '../Breadcrumbs/Breadcrumbs'
import { Button } from '../ui/button'

export function DesktopTitleBar() {
  const [pinned, setPinned] = useState(false)
  const [pending, setPending] = useState(false)
  const { route } = useHashRoute()
  const { data } = useSWR<{ name: string }>('/api/project/workspaces', (path: string) =>
    apiGet<{ name: string }>({ path }),
  )

  const items: BreadcrumbItem[] = [
    { label: 'Agent Center', href: withAgentCenterParams('#/projects') },
  ]
  if (route.name !== 'projects' && data?.name) {
    items.push({ label: data.name, href: withAgentCenterParams('#/') })
  }
  if (route.name === 'workspace') items.push({ label: 'Main' })
  if (route.name === 'features') items.push({ label: 'Feature Manager' })
  if (route.name === 'feature' || route.name === 'feature-history') {
    items.push({ label: 'Feature Manager', href: withAgentCenterParams('#/feature-manager') })
    items.push({ label: route.featureId })
    if (route.name === 'feature-history') items.push({ label: 'History' })
  }
  if (route.name === 'agent-settings') items.push({ label: 'Settings' })
  if (route.name === 'agent-types') items.push({ label: 'Agent types' })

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
      <Breadcrumbs items={items} className='min-w-0 overflow-hidden [app-region:no-drag]' />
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
