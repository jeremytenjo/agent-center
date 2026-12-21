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
 * Asks macOS for a permission, opens its pane in System Settings and shows
 * the app in Finder. Newer macOS versions refuse to prompt for Screen
 * Recording and Accessibility, so Agent Center does not appear in either list
 * by itself: the person drags it in from Finder. Agents and project servers
 * Agent Center starts use its grants.
 */
export async function requestSystemPermission(props: {
  permission: SystemPermission
}): Promise<SystemPermissionStatus> {
  if (process.platform !== 'darwin') return readSystemPermissions()
  if (props.permission === 'screen') {
    if (systemPreferences.getMediaAccessStatus('screen') === 'granted')
      return readSystemPermissions()
    // Capturing is what asks for access; Electron has no request API for it.
    await desktopCapturer
      .getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } })
      .catch(() => undefined)
  } else if (systemPreferences.isTrustedAccessibilityClient(true))
    return readSystemPermissions()
  await shell.openExternal(settingsPane[props.permission])
  const bundle = appBundlePath()
  if (bundle) shell.showItemInFolder(bundle)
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
