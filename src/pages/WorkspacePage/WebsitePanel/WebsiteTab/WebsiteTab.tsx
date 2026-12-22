import { useContext, useEffect, useState } from 'react'
import { type IDockviewPanelHeaderProps } from 'dockview-react'

import { PanelTab } from '@agent-center/components/ui/PanelTab/DockPanelTab/DockPanelTab'
import { PinStateIcon } from '../../../../components/ui/PinStateIcon'
import { WorkingBorder } from '@agent-center/components/ui/WorkingBorder/WorkingBorder'
import { useBrowserAgentActive } from '@agent-center/modules/browser/lib/useBrowserAgentActive/useBrowserAgentActive'
import { desktopBridge } from '@agent-center/utils/host/host/host'
import { WorkspaceIdentityContext, previewIdFor } from '../../workspaceDockContext'
import type { WebsiteParams } from '../WebsitePanel'

/**
 * A Browser panel tab: favicon, pin state and title. While an agent drives
 * the tab it shows the running border conversation rows use.
 */
export function WebsiteTab(props: IDockviewPanelHeaderProps<WebsiteParams>) {
  const workspaceId = useContext(WorkspaceIdentityContext)
  const pinned = props.params.pinned === true
  const agentActive = useBrowserAgentActive({
    tabId: previewIdFor({ workspaceId, panelId: props.api.id }),
  })
  const [favicon, setFavicon] = useState(props.params.favicon)
  useEffect(() => {
    setFavicon(props.params.favicon)
    const subscription = props.api.onDidParametersChange((params) =>
      setFavicon((params as WebsiteParams).favicon),
    )
    return () => subscription.dispose()
  }, [props.api, props.params.favicon])
  return (
    <PanelTab
      tab={props}
      className='max-w-72'
      tooltip={agentActive ? 'An agent is using this tab' : undefined}
      icon={
        <>
          {agentActive ? (
            <WorkingBorder className='rounded-[calc(var(--radius)-3px)]' />
          ) : null}
          {pinned ? (
            <PinStateIcon
              pinned
              label='Pinned'
              className='size-3 shrink-0 text-muted-foreground'
            />
          ) : null}
          {favicon ? (
            <img
              src={favicon}
              alt=''
              className='size-4 shrink-0'
              onError={() => setFavicon(undefined)}
            />
          ) : null}
        </>
      }
      hideClose={props.params.project === true || pinned}
      onClose={() => {
        desktopBridge()?.removePreview(
          previewIdFor({ workspaceId, panelId: props.api.id }),
        )
        props.api.close()
      }}
    />
  )
}
