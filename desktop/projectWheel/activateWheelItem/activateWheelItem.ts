import {
  ADD_EXISTING_PROJECT_ITEM_ID,
  ADD_PROJECT_ITEM_ID,
  WHEEL_GLOBAL_ACTIONS,
  type WheelGlobalPage,
} from '../../../src/modules/projectWheel/core/projectWheelTypes'

export type WheelActivation =
  | { kind: 'focused'; directory: string }
  | { kind: 'launched'; directory: string }
  | { kind: 'projects' }
  | { kind: 'new-project' }
  | { kind: 'add-existing-project' }
  | { kind: 'global-page'; page: WheelGlobalPage }

/**
 * Turns a wheel selection into the existing window actions. A project with a
 * window is focused where it is: restored if minimized and activated, so macOS
 * takes the person to its Space instead of moving the window. A closed project
 * opens through the normal project launch, and a launch already under way is
 * joined rather than started twice.
 */
export function createWheelActivator<T>(props: {
  projects: () => { path: string; available: boolean }[]
  findWindow: (directory: string) => T | undefined
  focusWindow: (window: T) => void
  launchProject: (directory: string) => Promise<void>
  openProjects: () => Promise<void>
  openGlobalPage: (page: WheelGlobalPage) => Promise<void>
  requestNewProject: () => Promise<void>
  requestExistingProject: () => Promise<void>
}) {
  const launching = new Map<string, Promise<void>>()

  return {
    async activate(itemId: string): Promise<{ activation: WheelActivation }> {
      const globalAction = WHEEL_GLOBAL_ACTIONS.find((action) => action.id === itemId)
      if (globalAction) {
        await props.openGlobalPage(globalAction.page)
        return { activation: { kind: 'global-page', page: globalAction.page } }
      }
      if (itemId === 'more-projects') {
        await props.openProjects()
        return { activation: { kind: 'projects' } }
      }
      if (itemId === ADD_PROJECT_ITEM_ID) {
        await props.requestNewProject()
        return { activation: { kind: 'new-project' } }
      }
      if (itemId === ADD_EXISTING_PROJECT_ITEM_ID) {
        await props.requestExistingProject()
        return { activation: { kind: 'add-existing-project' } }
      }
      if (!props.projects().some((item) => item.path === itemId && item.available))
        throw new Error('Project is not registered or is unavailable.')
      const open = props.findWindow(itemId)
      if (open) {
        props.focusWindow(open)
        return { activation: { kind: 'focused', directory: itemId } }
      }
      const pending =
        launching.get(itemId) ??
        props.launchProject(itemId).finally(() => launching.delete(itemId))
      launching.set(itemId, pending)
      await pending
      return { activation: { kind: 'launched', directory: itemId } }
    },
  }
}
