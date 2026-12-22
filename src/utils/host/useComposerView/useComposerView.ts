import { projectStorageKey } from '@agent-center/utils/project/projectStorage/projectStorage'
import { useSyncExternalStore } from 'react'
import {
  agentSidebarWidthKey,
  clampAgentSidebarWidth,
} from '@agent-center/pages/AgentCenterPage/utils/agentCenterFormat'
import { desktopBridge } from '../host/host'

const storageKey = 'ac:composer-view'
const changeEvent = 'ac:composer-view-change'

/** The desktop app's value for this page, read from the host once. */
let desktopValue: boolean | undefined

/** Outside the desktop app the view is kept in this project's browser storage. */
function browserKey(): string {
  return projectStorageKey({ key: storageKey })
}

export function readComposerView(): boolean {
  if (typeof window === 'undefined') return false
  const bridge = desktopBridge()
  if (bridge?.savedComposerView) {
    if (desktopValue === undefined) {
      try {
        desktopValue = bridge.savedComposerView() === true
      } catch {
        desktopValue = false
      }
    }
    return desktopValue
  }
  try {
    return window.localStorage.getItem(browserKey()) === '1'
  } catch {
    return false
  }
}

/**
 * Turns Composer View on or off and saves it for this project. The desktop app
 * keeps it with the host, because the page's origin changes on every reload.
 */
export function setComposerView(enabled: boolean): void {
  if (typeof window === 'undefined') return
  const bridge = desktopBridge()
  if (bridge?.saveComposerView) {
    desktopValue = enabled
    void bridge.saveComposerView(enabled).catch(() => undefined)
  } else {
    try {
      window.localStorage.setItem(browserKey(), enabled ? '1' : '0')
    } catch {
      /* The view still changes for this session. */
    }
  }
  window.dispatchEvent(new Event(changeEvent))
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === browserKey()) onChange()
  }
  window.addEventListener(changeEvent, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(changeEvent, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

/**
 * Composer View: the project shell shows only the agents rail, with its
 * composer, and hides the workspace panels and their tabs. Saved per project
 * and toggled from the window's More actions menu.
 */
export function useComposerView(): { enabled: boolean; toggle: () => void } {
  const enabled = useSyncExternalStore(subscribe, readComposerView, () => false)
  return { enabled, toggle: () => setComposerView(!readComposerView()) }
}

/** The agents rail's saved width, which is the width the window narrows to. */
export function composerViewWindowWidth(): number {
  const fallback =
    typeof window === 'undefined' ? 384 : Math.min(384, window.innerWidth * 0.4)
  try {
    const stored = Number(window.localStorage.getItem(agentSidebarWidthKey))
    return clampAgentSidebarWidth(
      Number.isFinite(stored) && stored > 0 ? stored : fallback,
    )
  } catch {
    return clampAgentSidebarWidth(fallback)
  }
}
