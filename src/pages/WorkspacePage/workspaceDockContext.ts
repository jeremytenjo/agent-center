import { createContext } from 'react'
import { type IDockviewPanel } from 'dockview-react'
import type { BrowserHistoryEntry } from '@agent-center/modules/browser/lib/browserHistory/browserHistory'
import { type FileParams } from './FilePanel/FilePanel'
import { desktopBridge } from '@agent-center/utils/host/host/host'

export const WorkspaceIdentityContext = createContext('main')
export const MainPreviewFavoriteContext = createContext<BrowserHistoryEntry | null>(null)
export const previewIdFor = (props: { workspaceId: string; panelId: string }): string =>
  `workspace-${props.workspaceId}-${props.panelId}`

export const AddWebsiteContext = createContext<(props: { groupId?: string }) => void>(
  () => {},
)

export function closePanel(props: { panel: IDockviewPanel; workspaceId?: string }): void {
  if ((props.panel.params as { pinned?: boolean } | undefined)?.pinned) return
  if (
    (props.panel.params as FileParams | undefined)?.dirty &&
    !window.confirm('Discard unsaved changes?')
  )
    return
  if (props.workspaceId && props.panel.view.contentComponent === 'website')
    desktopBridge()?.removePreview(
      previewIdFor({ workspaceId: props.workspaceId, panelId: props.panel.id }),
    )
  props.panel.api.close()
}
