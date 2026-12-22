import useSWR from 'swr'

import type { HostView } from '@agent-center/utils/host/desktopBridgeTypes/desktopBridgeTypes'
import { desktopBridge } from '../../../../utils/host/host/host'

/**
 * The desktop host's build and snapshot state. Polls closely while an update
 * is prepared or waiting to restart, so the title bar follows it.
 */
export function useHostView() {
  return useSWR<HostView | undefined>(
    desktopBridge()?.hostStatus ? 'desktop:host-status' : null,
    () => desktopBridge()?.hostStatus?.(),
    {
      refreshInterval: (latest) =>
        latest?.available && (latest.preparing || latest.update?.phase === 'preparing')
          ? 1_000
          : latest?.available && latest.restartPending
            ? 3_000
            : latest?.available && latest.build === 'dev'
              ? 8_000
              : 60_000,
      revalidateOnFocus: true,
    },
  )
}
