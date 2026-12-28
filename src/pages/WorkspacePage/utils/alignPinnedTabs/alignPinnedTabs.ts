import type { DockviewApi, IDockviewPanel } from 'dockview-react'

/** A tab that stays at the start of its group: a pinned tab, or the project's own tab. */
export function isLeadingTab(panel: IDockviewPanel): boolean {
  const params = (panel.params ?? {}) as { pinned?: boolean; project?: boolean }
  return panel.id === 'project' || params.project === true || params.pinned === true
}

let aligning = false

/** Moves a tab after its pin changed, and after drags, so pinned tabs stay first. */
export function keepPinnedTabsLeft(props: { api: DockviewApi }): void {
  alignPinnedTabs(props)
  props.api.onDidMovePanel(() => alignPinnedTabs(props))
  props.api.onDidAddPanel(() => alignPinnedTabs(props))
}

/**
 * Keeps pinned tabs at the left of each group, as VS Code does: pinned tabs keep
 * their order before the unpinned ones, which keep theirs after them. A tab just
 * pinned joins the end of the pinned run; a tab just unpinned leads the rest.
 */
export function alignPinnedTabs(props: { api: DockviewApi }): void {
  if (aligning) return
  aligning = true
  try {
    for (const group of props.api.groups) {
      const panels = [...group.panels]
      const desired = [
        ...panels.filter((panel) => isLeadingTab(panel)),
        ...panels.filter((panel) => !isLeadingTab(panel)),
      ]
      // Moving a group's active tab would activate its neighbour, so the active
      // tab stays put: the tabs after it are placed from the end, then the tabs
      // before it from the start.
      const activeIndex = desired.findIndex((panel) => panel === group.activePanel)
      const move = (panel: IDockviewPanel, index: number): void => {
        if (group.panels[index]?.id === panel.id) return
        panel.api.moveTo({ group, position: 'center', index, skipSetActive: true })
      }
      for (let index = desired.length - 1; index > activeIndex; index -= 1) {
        const fromEnd = desired.length - 1 - index
        // The index counts the tabs after the panel is taken out.
        move(desired[index], group.panels.length - 1 - fromEnd)
      }
      for (let index = 0; index < activeIndex; index += 1) move(desired[index], index)
    }
  } finally {
    aligning = false
  }
}
