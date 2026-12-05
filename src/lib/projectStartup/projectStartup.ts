export type WorkspaceStartupSnapshot = {
  workspaceId: string
  workspaceName: string
  electronPreview: boolean
}

export type ProjectStartup = {
  storageScope: string
  projectName: string
  projectPath: string
  sectionsLayout: unknown
  workspace: WorkspaceStartupSnapshot | null
}

let startup: ProjectStartup | null = null

export function setProjectStartup(props: { startup: ProjectStartup | null }): void {
  startup = props.startup
}

export function getProjectStartup(): ProjectStartup | null {
  return startup
}

export function projectElectronPanelAvailability(props: {
  detected?: boolean
  savedCapability?: boolean
  savedPanel: boolean
}): { available: boolean } {
  return {
    available: props.detected ?? props.savedCapability ?? props.savedPanel,
  }
}
