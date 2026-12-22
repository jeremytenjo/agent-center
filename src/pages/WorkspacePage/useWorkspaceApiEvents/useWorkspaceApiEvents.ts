import { useEffect } from 'react'

import { subscribeApiEvents } from '@agent-center/utils/api/apiEvents/subscribeApiEvents/subscribeApiEvents'
import {
  dispatchWorkspaceProjectFileChanged,
  dispatchWorkspaceProjectFilesChanged,
} from '@agent-center/modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'
import { desktopBridge } from '@agent-center/utils/host/host/host'

/**
 * Relays server file events to the workspace panels: project file changes, and
 * open-file requests such as a line inspected in the preview.
 */
export function useWorkspaceApiEvents() {
  useEffect(() => {
    const subscription = subscribeApiEvents({
      listener: (event) => {
        if (event.type === 'project-file-changed' && typeof event.path === 'string') {
          dispatchWorkspaceProjectFileChanged(event.path)
          return
        }
        // Files changed outside Agent Center (agents, terminals, other editors).
        if (event.type === 'project-files-changed' && Array.isArray(event.paths)) {
          dispatchWorkspaceProjectFilesChanged({
            paths: event.paths.filter((path): path is string => typeof path === 'string'),
            structural: event.structural === true,
          })
          return
        }
        if (event.type !== 'open-file' || typeof event.path !== 'string') return
        window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
        window.dispatchEvent(
          new CustomEvent('workspace-open-file', {
            detail: {
              path: event.path,
              ...(typeof event.line === 'number' ? { line: event.line } : {}),
              ...(typeof event.column === 'number' ? { column: event.column } : {}),
            },
          }),
        )
        // The inspected line is opened from the preview, so the click leaves
        // focus there or in another window. Take it back so the editor keeps
        // the caret the reveal just placed.
        desktopBridge()?.focusWindow?.()
      },
    })
    return () => subscription.unsubscribe()
  }, [])
}
