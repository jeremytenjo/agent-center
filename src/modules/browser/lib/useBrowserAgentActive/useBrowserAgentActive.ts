import { useEffect, useState } from 'react'

import { desktopBridge } from '../../../../utils/host/host/host'

/** How long a tab stays marked after an agent's last action on it. */
export const AGENT_ACTIVE_MS = 6000

/**
 * Whether an agent is driving the Browser panel tab `tabId` (its preview id):
 * true from an agent action until `AGENT_ACTIVE_MS` pass without another.
 */
export function useBrowserAgentActive(props: { tabId: string }): boolean {
  const [active, setActive] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = desktopBridge()?.onBrowserAgentAction?.((action) => {
      if (action.tabId !== props.tabId) return
      setActive(true)
      clearTimeout(timer)
      timer = setTimeout(() => setActive(false), AGENT_ACTIVE_MS)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe?.()
      setActive(false)
    }
  }, [props.tabId])
  return active
}
