import type { DockviewApi } from 'dockview-react'
import { projectStorageKey } from '../../../../../../utils/project/projectStorage/projectStorage'
import { readWorkspaceLayout } from '../../../../../../pages/WorkspacePage/utils/workspaceLayout'
import { desktopBridge } from '../../../../../../utils/host/host/host'
import { prepareTerminalLayout } from '../prepareTerminalLayout/prepareTerminalLayout'

const storageKey = 'agent-center-terminal-layout-v1'

export function saveTerminalLayout(props: {
  api: DockviewApi
  workspaceId: string
}): void {
  const { workspaceId } = props
  // Strip one-shot commands from a copy; Dockview's snapshot shares panel parameters.
  const snapshot = {
    version: 1,
    layout: prepareTerminalLayout({ layout: props.api.toJSON() }).layout,
  }
  try {
    localStorage.setItem(
      projectStorageKey({ key: `${storageKey}:${workspaceId}` }),
      JSON.stringify(snapshot),
    )
  } catch {
    /* Keep the active layout. */
  }
  void desktopBridge()
    ?.saveLayout(snapshot, { scope: 'terminal', workspaceId })
    .catch(() => undefined)
}

/** The saved layout: the desktop host's copy wins over this browser's. */
export async function loadTerminalLayout(props: { workspaceId: string }) {
  const { workspaceId } = props
  let layout = null
  try {
    const value = localStorage.getItem(
      projectStorageKey({ key: `${storageKey}:${workspaceId}` }),
    )
    if (value) layout = readWorkspaceLayout({ value: JSON.parse(value) })
  } catch {
    /* Use the default layout. */
  }
  try {
    const value = await desktopBridge()?.loadLayout({
      scope: 'terminal',
      workspaceId,
    })
    const saved = readWorkspaceLayout({ value })
    if (saved) layout = saved
  } catch {
    /* Use the local layout. */
  }
  return layout
}
