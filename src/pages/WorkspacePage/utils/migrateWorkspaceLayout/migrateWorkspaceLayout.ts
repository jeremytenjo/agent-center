import type { DockviewApi } from 'dockview-react'

/**
 * Moves the Files panel next to the Terminal (or the Browser) in a saved layout
 * that put it elsewhere, so older layouts open with the current tab order.
 */
export function migrateWorkspaceLayout(props: { api: DockviewApi }): void {
  const files = props.api.getPanel('files')
  const main = props.api.getPanel('main')
  if (!files || !main) return
  const group = main.api.group
  const terminal = props.api.getPanel('terminal')
  const anchor = terminal?.api.group === group ? terminal : main
  const anchorIndex = group.panels.findIndex((panel) => panel.id === anchor.id)
  const filesIndex = group.panels.findIndex((panel) => panel.id === 'files')
  const targetIndex = anchorIndex + 1
  if (files.api.group === group && filesIndex === targetIndex) return
  files.api.moveTo({
    group,
    position: 'center',
    index: targetIndex,
    skipSetActive: true,
  })
}
