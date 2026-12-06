import { desktopCapturer, ipcMain, shell, systemPreferences } from 'electron'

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
  }
  return readSystemPermissions()
}

export function registerSystemPermissionHandlers(): void {
  ipcMain.handle('permissions:status', () => readSystemPermissions())
  ipcMain.handle('permissions:request', (_event, permission: unknown) => {
    if (permission !== 'screen' && permission !== 'accessibility')
      throw new Error('Unknown permission')
    return requestSystemPermission({ permission })
  })
}
