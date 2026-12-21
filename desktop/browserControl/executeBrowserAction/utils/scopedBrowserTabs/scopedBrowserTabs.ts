import type {
  BrowserControlWindow,
  BrowserControlView,
  BrowserTabInfo,
} from '../../../browserControlTypes'
import type { AgentTabScope } from '../../../createAgentTabScope/createAgentTabScope'

export function openTabs(props: {
  target: BrowserControlWindow
}): [string, BrowserControlView][] {
  return [...props.target.views.entries()].filter(
    ([, view]) => !view.webContents.isDestroyed(),
  )
}

function isShown(props: { view: BrowserControlView }): boolean {
  const bounds = props.view.getBounds()
  return props.view.getVisible() && bounds.width > 0 && bounds.height > 0
}

export function listScopedTabs(props: {
  target: BrowserControlWindow
  scope: AgentTabScope
  agentId: string
}): { tabs: BrowserTabInfo[]; otherAgentTabs: number } {
  const entries = openTabs({ target: props.target })
  const { tabId: current } = props.scope.pick({
    agentId: props.agentId,
    tabs: entries.map(([id, view]) => ({ id, visible: isShown({ view }) })),
  })
  const tabs: BrowserTabInfo[] = []
  let otherAgentTabs = 0
  entries.forEach(([id, view]) => {
    const access = props.scope.access({ agentId: props.agentId, tabId: id })
    if (access === 'other-agent') {
      otherAgentTabs += 1
      return
    }
    tabs.push({
      id,
      url: view.webContents.getURL(),
      title: view.webContents.getTitle(),
      visible: view.getVisible(),
      bounds: view.getBounds(),
      access,
      current: id === current,
    })
  })
  return { tabs, otherAgentTabs }
}

export function resolveTab(props: {
  target: BrowserControlWindow
  scope: AgentTabScope
  agentId: string
  tabId?: string
}): { tabId: string; view: BrowserControlView } {
  if (props.tabId) {
    const requested = props.target.views.get(props.tabId)
    if (!requested || requested.webContents.isDestroyed())
      throw new Error(`Browser tab "${props.tabId}" is not open.`)
    if (
      props.scope.access({ agentId: props.agentId, tabId: props.tabId }) === 'other-agent'
    )
      throw new Error(
        `Browser tab "${props.tabId}" belongs to another agent. Open your own tab with browser_tabs (action "open").`,
      )
    return { tabId: props.tabId, view: requested }
  }
  const entries = openTabs({ target: props.target })
  const { tabId } = props.scope.pick({
    agentId: props.agentId,
    tabs: entries.map(([id, view]) => ({ id, visible: isShown({ view }) })),
  })
  const view = tabId ? props.target.views.get(tabId) : undefined
  if (!tabId || !view)
    throw new Error(
      'No Browser panel tab is available to you. Open one with browser_tabs (action "open"), or ask the user to open the Browser panel in the workspace.',
    )
  return { tabId, view }
}
