import { useCallback, useEffect, useState } from 'react'

import type { SystemPermissionStatus } from '@agent-center/utils/host/desktopBridgeTypes/desktopBridgeTypes'
import { desktopBridge } from '@agent-center/utils/host/host/host'

export type SystemPermission = 'screen' | 'accessibility'

export const isPermissionGranted = (props: {
  status: SystemPermissionStatus
  id: SystemPermission
}): boolean =>
  props.id === 'screen' ? props.status.screen === 'granted' : props.status.accessibility

/**
 * The macOS access Agent Center holds in its own name, kept current while the
 * page is open: a grant made in System Settings shows up when the person comes
 * back, or within two seconds when they toggle it side by side.
 */
export function useSystemPermissions() {
  const desktop = desktopBridge()
  const available = Boolean(desktop?.systemPermissions && desktop.requestSystemPermission)
  const [status, setStatus] = useState<SystemPermissionStatus | null>(null)
  const [requesting, setRequesting] = useState<SystemPermission | null>(null)
  const [requested, setRequested] = useState<Set<SystemPermission>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(() => {
    void desktop
      ?.systemPermissions?.()
      .then(setStatus)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
  }, [desktop])

  useEffect(() => {
    if (!available) return
    refresh()
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 2000)
    return () => {
      window.removeEventListener('focus', refresh)
      window.clearInterval(timer)
    }
  }, [available, refresh])

  const request = async (permission: SystemPermission): Promise<void> => {
    if (!desktop?.requestSystemPermission) return
    setRequesting(permission)
    try {
      setStatus(await desktop.requestSystemPermission(permission))
      setRequested((current) => new Set(current).add(permission))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setRequesting(null)
    }
  }

  /**
   * Restarts Agent Center through its launcher, so macOS applies new grants.
   * macOS's own "Quit & Reopen" starts the bare Electron binary instead.
   */
  const restart = desktop?.reloadHost ? () => desktop.reloadHost?.() : null

  return { available, status, requesting, requested, error, request, restart }
}
