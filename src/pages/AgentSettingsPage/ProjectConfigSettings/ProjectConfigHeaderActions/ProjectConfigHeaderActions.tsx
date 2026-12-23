import useSWR from 'swr'
import type { ProjectConfigView } from '../../../../schemas/projectConfig.schema'
import { apiGet } from '../../../../utils/api/api/api'
import { useState } from 'react'
import { desktopBridge } from '../../../../utils/host/host/host'
import { withAgentCenterParams } from '../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { Button } from '../../../../components/ui/button'
import { RefreshCwIcon, FileCode2Icon } from 'lucide-react'

/** Reload and open actions for the Project Configuration tab header. */
export function ProjectConfigHeaderActions() {
  const { data, isLoading, mutate } = useSWR<ProjectConfigView>(
    '/api/project/config',
    (path: string) => apiGet<ProjectConfigView>({ path }),
  )
  const [reloading, setReloading] = useState(false)
  const configPath = data?.file ?? 'agent-center.config.ts'

  const reload = async (): Promise<void> => {
    setReloading(true)
    try {
      const next = await apiGet<ProjectConfigView>({
        path: '/api/project/config?refresh=1',
      })
      await mutate(next, false)
    } catch {
      // The config form below shows the load error.
    } finally {
      setReloading(false)
    }
  }

  const openInEditor = (): void => {
    const open = (): void => {
      window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
      window.dispatchEvent(
        new CustomEvent('workspace-open-file', { detail: { path: configPath } }),
      )
    }
    if (!desktopBridge()) {
      window.location.hash = withAgentCenterParams('#/')
      requestAnimationFrame(open)
      return
    }
    open()
  }

  return (
    <>
      <Button
        type='button'
        variant='outline'
        size='sm'
        disabled={isLoading || reloading}
        onClick={() => void reload()}
      >
        <RefreshCwIcon data-icon='inline-start' />
        Reload
      </Button>
      <Button type='button' variant='outline' size='sm' onClick={openInEditor}>
        <FileCode2Icon data-icon='inline-start' />
        Open config
      </Button>
    </>
  )
}
