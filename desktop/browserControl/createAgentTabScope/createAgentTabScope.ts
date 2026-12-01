export type ScopedTab = {
  id: string
  visible: boolean
}

export type TabAccess = 'own' | 'shared' | 'other-agent'

export type AgentTabScope = {
  /** Records that `agentId` opened `tabId`; only that agent can use it. */
  claim: (props: { agentId: string; tabId: string }) => void
  /** Who may use a tab, seen from `agentId`. Tabs the user opened are shared. */
  access: (props: { agentId: string; tabId: string }) => TabAccess
  /** The tab an agent acts on when it names none. */
  pick: (props: { agentId: string; tabs: ScopedTab[] }) => { tabId?: string }
  /** Remembers the outside activity count an agent last saw in a tab, and that it used the tab. */
  see: (props: { agentId: string; tabId: string; activity: number }) => void
  /** Whether the tab changed outside the agent since it last looked. A tab it never saw has not. */
  changedSinceSeen: (props: {
    agentId: string
    tabId: string
    activity: number
  }) => boolean
  /** Forgets tabs that are no longer open. */
  prune: (props: { openTabIds: string[] }) => void
}

/**
 * Keeps agents in one window from driving each other's Browser panel tabs.
 * A tab an agent opened belongs to it; tabs the user opened are shared. Each
 * agent also remembers its current tab and how much outside activity it has
 * seen in every tab, which is how the control server notices the user moved.
 */
export function createAgentTabScope(): { scope: AgentTabScope } {
  const owners = new Map<string, string>()
  const lastTab = new Map<string, string>()
  const seen = new Map<string, Map<string, number>>()

  const access = (props: { agentId: string; tabId: string }): TabAccess => {
    const owner = owners.get(props.tabId)
    if (!owner) return 'shared'
    return owner === props.agentId ? 'own' : 'other-agent'
  }

  const scope: AgentTabScope = {
    claim: (props) => {
      owners.set(props.tabId, props.agentId)
      lastTab.set(props.agentId, props.tabId)
    },
    access,
    pick: (props) => {
      const usable = props.tabs.filter(
        (tab) => access({ agentId: props.agentId, tabId: tab.id }) !== 'other-agent',
      )
      const remembered = lastTab.get(props.agentId)
      if (remembered && usable.some((tab) => tab.id === remembered))
        return { tabId: remembered }
      const visible = usable.find((tab) => tab.visible)
      if (visible) return { tabId: visible.id }
      const own = usable.filter(
        (tab) => access({ agentId: props.agentId, tabId: tab.id }) === 'own',
      )
      return { tabId: (own.at(-1) ?? usable.at(-1))?.id }
    },
    see: (props) => {
      const counts = seen.get(props.agentId) ?? new Map<string, number>()
      counts.set(props.tabId, props.activity)
      seen.set(props.agentId, counts)
      lastTab.set(props.agentId, props.tabId)
    },
    changedSinceSeen: (props) => {
      const last = seen.get(props.agentId)?.get(props.tabId)
      return last !== undefined && last !== props.activity
    },
    prune: (props) => {
      const open = new Set(props.openTabIds)
      ;[...owners.keys()].forEach((tabId) => {
        if (!open.has(tabId)) owners.delete(tabId)
      })
      lastTab.forEach((tabId, agentId) => {
        if (!open.has(tabId)) lastTab.delete(agentId)
      })
      seen.forEach((counts) =>
        [...counts.keys()].forEach((tabId) => {
          if (!open.has(tabId)) counts.delete(tabId)
        }),
      )
    },
  }
  return { scope }
}
