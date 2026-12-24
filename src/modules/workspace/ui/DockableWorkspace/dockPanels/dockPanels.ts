import type { DockviewApi } from 'dockview-react'
import removeEmptyDockGroups from '../removeEmptyGroups'
import { loadDockableWorkspaceLayout } from '../layoutStorage'
import { desktopBridge } from '../../../../../utils/host/host/host'
import type { DockableWorkspacePanel, DockableWorkspaceProps } from '../DockableWorkspace'

export function visiblePanels(panels: DockableWorkspacePanel[]) {
  return panels.filter((panel) => !panel.hidden)
}

export function addDockPanel(props: { api: DockviewApi; panel: DockableWorkspacePanel }) {
  const { api, panel } = props
  api.addPanel({
    id: panel.id,
    component: panel.id,
    title: panel.label ?? (typeof panel.title === 'string' ? panel.title : panel.id),
    position: panel.defaultPosition,
    initialHeight: panel.initialHeight,
    initialWidth: panel.initialWidth,
    inactive: panel.inactive,
    renderer: 'always',
  })
}

export function removeEmptyGroups(props: { api: DockviewApi | null }) {
  const { api } = props
  if (!api) return
  removeEmptyDockGroups({
    groups: api.groups,
    removeGroup: (group) => {
      api.removeGroup(group)
    },
  })
}

/** Restores the saved layout (the desktop host's copy first); false when there was none or it failed. */
export async function restoreSavedLayout(props: {
  api: DockviewApi
  config: DockableWorkspaceProps
  isCurrent: () => boolean
}): Promise<{ restored: boolean; stale: boolean }> {
  const { api, config } = props
  try {
    const local = loadDockableWorkspaceLayout({
      storageKey: config.storageKey,
    }).layout
    let saved =
      config.startupLayout === undefined
        ? local
        : ((config.startupLayout as typeof local) ?? local)
    const bridge = desktopBridge()
    if (config.startupLayout === undefined && bridge) {
      try {
        const stored = await bridge.loadLayout('sections')
        if (!props.isCurrent()) return { restored: false, stale: true }
        if (stored) saved = stored as typeof local
      } catch {
        /* Use the local copy. */
      }
    }
    if (saved) {
      api.fromJSON(saved as unknown as Parameters<DockviewApi['fromJSON']>[0])
      if (saved.layoutVersion !== config.layoutVersion)
        config.migrateLayout?.({ api: api })
      config.panels
        .filter((panel) => panel.hidden)
        .forEach((panel) => {
          const hidden = api.getPanel(panel.id)
          if (hidden) api.removePanel(hidden)
        })
      return { restored: true, stale: false }
    }
  } catch {
    api.clear()
  }
  return { restored: false, stale: false }
}

/** Adds the panels the layout is missing, or every panel when the restored layout is unusable. */
export function addMissingPanels(props: {
  api: DockviewApi
  panels: DockableWorkspacePanel[]
  restored: boolean
}) {
  const { api, restored } = props
  const ids = api.panels.map((panel) => {
    return panel.id
  })
  const valid =
    restored && ids.every((id) => props.panels.some((panel) => panel.id === id))
  if (!valid) {
    api.clear()
    visiblePanels(props.panels).forEach((panel) => {
      addDockPanel({ api, panel })
    })
  } else {
    visiblePanels(props.panels)
      .filter((panel) => !ids.includes(panel.id))
      .forEach((panel) => {
        addDockPanel({ api, panel })
      })
  }
}

/** Removes panels that are no longer shown and adds new ones, keeping the active panel in front. */
export function syncDockPanels(props: {
  api: DockviewApi
  config: DockableWorkspaceProps
}) {
  const { api, config } = props
  const wanted = new Set(
    visiblePanels(config.panels).map((panel) => {
      return panel.id
    }),
  )
  api.panels
    .filter((panel) => !wanted.has(panel.id))
    .forEach((panel) => api.removePanel(panel))
  removeEmptyGroups({ api })
  const present = new Set(
    api.panels.map((panel) => {
      return panel.id
    }),
  )
  visiblePanels(config.panels)
    .filter((panel) => !present.has(panel.id))
    .forEach((panel) => addDockPanel({ api, panel }))
  if (config.activePanel) {
    const active = api.getPanel(config.activePanel)
    if (active && api.activePanel?.id !== active.id) active.api.setActive()
  }
}
