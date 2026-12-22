import type { DockableWorkspacePanel } from '@agent-center/modules/workspace/ui/DockableWorkspace/DockableWorkspace'
import type { PanelTabOption } from '@agent-center/utils/navigation/useHiddenPanels/useHiddenPanels'

/** Browser anchors every other panel's default position, so it always shows. */
const lockedPanel = 'main'
/** The feature panel opens from a feature route, not from the tab menu. */
const routedPanel = 'feature'

/**
 * Marks the panels this project hides. A panel a route brings to the front
 * still shows, so a settings or Content Studio link never goes nowhere.
 */
export function applyHiddenPanels(props: {
  panels: DockableWorkspacePanel[]
  hidden: string[]
  activePanel?: string
}): DockableWorkspacePanel[] {
  return props.panels.map((panel) => ({
    ...panel,
    hidden:
      panel.id !== lockedPanel &&
      panel.id !== routedPanel &&
      panel.id !== props.activePanel &&
      props.hidden.includes(panel.id),
  }))
}

/** The tabs the title bar's Panel Tabs menu offers. */
export function panelTabOptions(props: {
  panels: DockableWorkspacePanel[]
}): PanelTabOption[] {
  return props.panels
    .filter((panel) => panel.id !== routedPanel)
    .map((panel) => ({
      id: panel.id,
      label: panel.label ?? panel.id,
      ...(panel.id === lockedPanel ? { locked: true } : {}),
    }))
}
