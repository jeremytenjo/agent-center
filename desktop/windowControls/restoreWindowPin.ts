import { readProjectWindowPreferences } from '../windowPreferences/windowPreferences'
import type { ControlledWindow } from './registerWindowControls'

/** Pins the window as its project was last left; the Projects screen is never pinned. */
export function restoreWindowPin(props: {
  target: ControlledWindow
  userDataDirectory: string
}): void {
  const { target } = props
  const pinned =
    !target.projectsScreen &&
    readProjectWindowPreferences({
      directory: props.userDataDirectory,
      project: target.project,
    }).alwaysOnTop
  target.window.setAlwaysOnTop(pinned)
}
