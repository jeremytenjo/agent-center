import { useSyncExternalStore } from 'react'
import {
  agentSidebarWidthKey,
  clampAgentSidebarWidth,
} from '../../pages/AgentCenterPage/utils/agentCenterFormat'

const storageKey = 'ac:composer-view'
const changeEvent = 'ac:composer-view-change'

export function readComposerView(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(storageKey) === '1'
  } catch {
    return false
  }
}

export function setComposerView(enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey, enabled ? '1' : '0')
  } catch {
    /* The view still changes for this session. */
  }
  window.dispatchEvent(new Event(changeEvent))
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === storageKey) onChange()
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
 * composer, and hides the workspace panels and their tabs. Persisted like the
 * agents rail and toggled from the window's More actions menu.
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
