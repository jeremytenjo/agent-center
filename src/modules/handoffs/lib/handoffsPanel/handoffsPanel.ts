import type { HandoffFilter } from '@agent-center/schemas/handoffView.schema'

/** The Handoffs panel's id in the workspace dock. */
export const HANDOFFS_PANEL_ID = 'handoffs'

export type HandoffsPanelTab = 'exchange' | 'live' | 'artifacts'

/** What a contextual action asks the panel to show. */
export type HandoffsPanelRequest = {
  handoffId?: string
  filter?: HandoffFilter
  tab?: HandoffsPanelTab
  /** Selecting one revision inside the detail. */
  revision?: number
  /** Selecting one run inside the detail (an execution attempt). */
  runId?: string
}

export const HANDOFFS_PANEL_REQUEST_EVENT = 'handoffs-panel-request'

let pending: HandoffsPanelRequest | null = null
let hosts = 0
const listeners = new Set<() => void>()

/** The workspace registers the panel while it is mounted; outside it there is nowhere to open. */
export function registerHandoffsPanelHost(): { unregister: () => void } {
  hosts += 1
  listeners.forEach((listener) => listener())
  return {
    unregister: () => {
      hosts -= 1
      listeners.forEach((listener) => listener())
    },
  }
}

export function subscribeHandoffsPanelHost(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function handoffsPanelAvailable(): boolean {
  return hosts > 0
}

/**
 * Brings the Handoffs panel forward through the workspace's existing
 * `workspace-show-panel` event and, when asked, selects a handoff, a filter,
 * or a detail tab. A panel that mounts after the request picks it up.
 */
export function openHandoffsPanel(request: HandoffsPanelRequest = {}): void {
  pending = request
  window.dispatchEvent(
    new CustomEvent<HandoffsPanelRequest>(HANDOFFS_PANEL_REQUEST_EVENT, {
      detail: request,
    }),
  )
  window.dispatchEvent(
    new CustomEvent('workspace-show-panel', { detail: HANDOFFS_PANEL_ID }),
  )
}

/** The request the panel has not handled yet, once. */
export function takeHandoffsPanelRequest(): HandoffsPanelRequest | null {
  const request = pending
  pending = null
  return request
}
