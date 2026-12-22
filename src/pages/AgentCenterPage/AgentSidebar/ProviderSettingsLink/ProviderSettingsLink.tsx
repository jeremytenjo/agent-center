import { SettingsIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { agentCenterSettingsLink } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'

/** The rail's link to AI provider settings, which only the Mac changes. */
export function ProviderSettingsLink() {
  const available = useHostCapability('providerAccounts')
  if (!available) return null
  const link = agentCenterSettingsLink()
  return (
    <Button asChild variant='ghost' size='icon-sm'>
      <a
        href={link.href}
        target={link.target}
        rel={link.target ? 'noreferrer' : undefined}
        aria-label='AI provider settings'
        title='AI provider settings'
      >
        <SettingsIcon />
      </a>
    </Button>
  )
}
