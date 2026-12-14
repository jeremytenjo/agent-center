import useSWR from 'swr'

import type { HostView } from '../../components/PreviewWorkspace/NativePreview'

/**
 * The desktop host's build and snapshot state. Polls closely while an update
 * is prepared or waiting to restart, so the title bar follows it.
 */
export function useHostView() {
  return useSWR<HostView | undefined>(
    window.agentCenterDesktop?.hostStatus ? 'desktop:host-status' : null,
    () => window.agentCenterDesktop?.hostStatus?.(),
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
