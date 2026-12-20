import { useSyncExternalStore } from 'react'

import type {
  TitleBarAction,
  TitleBarMenuState,
} from '../titleBarMenuActions/titleBarMenuActions'

let currentState: TitleBarMenuState | null = null
const stateListeners = new Set<() => void>()
const actionListeners = new Set<(action: TitleBarAction) => void>()

function statesEqual(a: TitleBarMenuState | null, b: TitleBarMenuState | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.agentsOpen === b.agentsOpen &&
    a.pinned === b.pinned &&
    a.composerView === b.composerView &&
    a.panelTabs === b.panelTabs &&
    a.phoneQr === b.phoneQr &&
    a.phoneApp === b.phoneApp
  )
}

function subscribeState(onChange: () => void): () => void {
  stateListeners.add(onChange)
  return () => {
    stateListeners.delete(onChange)
  }
}

function getSnapshot(): TitleBarMenuState | null {
  return currentState
}

/** Publishes the desktop title bar's current menu state for the command palette. */
export function setTitleBarMenuState(props: { state: TitleBarMenuState | null }): void {
  if (statesEqual(currentState, props.state)) return
  currentState = props.state
  stateListeners.forEach((listener) => listener())
}

/** Subscribes to the desktop title bar's live menu state (null outside the desktop app). */
export function useTitleBarMenuState(): { state: TitleBarMenuState | null } {
  const state = useSyncExternalStore(subscribeState, getSnapshot, () => null)
  return { state }
}

/** Dispatches a title bar menu action from renderer surfaces such as the command palette. */
export function dispatchTitleBarMenuAction(props: { action: TitleBarAction }): void {
  actionListeners.forEach((listener) => listener(props.action))
}

/** Registers the renderer handler (owned by DesktopTitleBar) for title bar menu actions. */
export function subscribeTitleBarMenuAction(props: {
  onAction: (action: TitleBarAction) => void
}): { unsubscribe: () => void } {
  actionListeners.add(props.onAction)
  return {
    unsubscribe: () => {
      actionListeners.delete(props.onAction)
    },
  }
}
