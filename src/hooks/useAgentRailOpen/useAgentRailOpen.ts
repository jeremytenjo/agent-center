import { useSyncExternalStore } from 'react'

const storageKey = 'ac:agents-rail-open'
const changeEvent = 'ac:agents-rail-change'

export function readAgentRailOpen(): boolean {
  if (typeof window === 'undefined') return true
  try {
    return window.localStorage.getItem(storageKey) !== '0'
  } catch {
    return true
  }
}

export function setAgentRailOpen(open: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey, open ? '1' : '0')
  } catch {
    /* The rail still toggles for this session. */
  }
  window.dispatchEvent(new Event(changeEvent))
}

export function openAgentRail(): void {
  setAgentRailOpen(true)
}

export function toggleAgentRail(): void {
  setAgentRailOpen(!readAgentRailOpen())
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

/** Shared, persisted visibility for the project-wide agents rail. */
export function useAgentRailOpen(): { open: boolean; toggle: () => void } {
  const open = useSyncExternalStore(subscribe, readAgentRailOpen, () => true)
  return { open, toggle: toggleAgentRail }
}
