import { desktopCapturer, shell, systemPreferences } from 'electron'
import { z } from 'zod'
import { ipcRouteFor } from '../ipcRoutes/ipcRoute'

export type SystemPermission = 'screen' | 'accessibility'

export type SystemPermissionStatus = {
  /** False off macOS, where these permissions do not exist. */
  supported: boolean
  screen: 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown'
  accessibility: boolean
}

const settingsPane: Record<SystemPermission, string> = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  accessibility:
    'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
}

export function readSystemPermissions(): SystemPermissionStatus {
  if (process.platform !== 'darwin')
    return { supported: false, screen: 'granted', accessibility: true }
  return {
    supported: true,
    screen: systemPreferences.getMediaAccessStatus('screen'),
    accessibility: systemPreferences.isTrustedAccessibilityClient(false),
  }
}

/**
 * Asks macOS for a permission. The first request shows the system prompt and
 * adds Agent Center to the list in System Settings; when the prompt was
 * already answered, the matching settings pane opens instead. Agents and
 * project servers Agent Center starts use its grants.
 */
export async function requestSystemPermission(props: {
  permission: SystemPermission
}): Promise<SystemPermissionStatus> {
  if (process.platform !== 'darwin') return readSystemPermissions()
  if (props.permission === 'screen') {
    const before = systemPreferences.getMediaAccessStatus('screen')
    if (before !== 'granted') {
      // Capturing is what registers the app and shows the prompt; Electron has
      // no request API for screen access.
      await desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } })
        .catch(() => undefined)
      if (before !== 'not-determined') await shell.openExternal(settingsPane.screen)
    }
  } else if (!systemPreferences.isTrustedAccessibilityClient(true)) {
    await shell.openExternal(settingsPane.accessibility)
    // Newer macOS versions do not let an app ask for Accessibility, so Agent
    // Center never appears in the list by itself. Show the app in Finder so
    // the person can drag it into the list.
    const bundle = appBundlePath()
    if (bundle) shell.showItemInFolder(bundle)
  }
  return readSystemPermissions()
}

/** The running app bundle, such as `/…/Agent Center.app`, or null when not run from one. */
export function appBundlePath(executable: string = process.execPath): string | null {
  const end = executable.indexOf('.app/Contents/MacOS/')
  return end < 0 ? null : executable.slice(0, end + 4)
}

const route = ipcRouteFor<unknown>()

/** The macOS permissions the Permissions tab shows and asks for. */
export const systemPermissionRoutes = [
  route({
    channel: 'permissions:status',
    mode: 'invoke',
    sender: 'window',
    handle: () => readSystemPermissions(),
  }),
  route({
    channel: 'permissions:request',
    mode: 'invoke',
    sender: 'window',
    invalid: 'Unknown permission',
    args: [z.enum(['screen', 'accessibility'])],
    handle: ({ args: [permission] }) => requestSystemPermission({ permission }),
  }),
]
