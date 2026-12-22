import { useSyncExternalStore } from 'react'
import { projectStorageKey } from '@agent-center/utils/project/projectStorage/projectStorage'
import { desktopBridge } from '@agent-center/utils/host/host/host'

const storageKey = 'ac:hidden-panels'
const changeEvent = 'ac:hidden-panels-change'
const empty: string[] = []

/** The desktop app's value for this page, read from the host once. */
let desktopValue: string[] | undefined
/** The last value read from browser storage, kept so snapshots stay stable. */
let browserValue: { raw: string | null; ids: string[] } | undefined

function parse(raw: string | null): string[] {
  try {
    const value: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string')
      : empty
  } catch {
    return empty
  }
}

/** Outside the desktop app the list is kept in this project's browser storage. */
function browserKey(): string {
  return projectStorageKey({ key: storageKey })
}

export function readHiddenPanels(): string[] {
  if (typeof window === 'undefined') return empty
  const bridge = desktopBridge()
  if (bridge?.savedHiddenPanels) {
    if (desktopValue === undefined) {
      try {
        const saved = bridge.savedHiddenPanels()
        desktopValue = Array.isArray(saved) ? saved : empty
      } catch {
        desktopValue = empty
      }
    }
    return desktopValue
  }
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(browserKey())
  } catch {
    /* Treat unavailable storage as nothing hidden. */
  }
  if (browserValue?.raw !== raw) browserValue = { raw, ids: parse(raw) }
  return browserValue.ids
}

/**
 * Saves which workspace panel tabs this project hides. The desktop app keeps
 * the list with the host, because the page's origin changes on every reload.
 */
export function setHiddenPanels(hiddenPanels: string[]): void {
  if (typeof window === 'undefined') return
  const bridge = desktopBridge()
  if (bridge?.saveHiddenPanels) {
    desktopValue = hiddenPanels
    void bridge.saveHiddenPanels(hiddenPanels).catch(() => undefined)
  } else {
    try {
      window.localStorage.setItem(browserKey(), JSON.stringify(hiddenPanels))
    } catch {
      /* The tabs still change for this session. */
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

/** Shows the panel tab if this project hides it, and hides it otherwise. */
export function togglePanelTab(panelId: string): void {
  const current = readHiddenPanels()
  setHiddenPanels(
    current.includes(panelId)
      ? current.filter((id) => id !== panelId)
      : [...current, panelId],
  )
}

export type PanelTabOption = { id: string; label: string; locked?: boolean }
/** The tabs the workspace offers, published so the title bar menu can list them. */
let panelTabOptions: PanelTabOption[] = []

export function publishPanelTabs(tabs: PanelTabOption[]): void {
  panelTabOptions = tabs
}

/** The title bar's Panel Tabs submenu: every offered tab and whether it shows. */
export function panelTabsMenuState(): (PanelTabOption & { shown: boolean })[] {
  const hidden = readHiddenPanels()
  return panelTabOptions.map((tab) => ({
    ...tab,
    shown: Boolean(tab.locked) || !hidden.includes(tab.id),
  }))
}

/**
 * The workspace panel tabs this project hides, chosen from the title bar's
 * Panel Tabs menu.
 */
export function useHiddenPanels(): string[] {
  return useSyncExternalStore(subscribe, readHiddenPanels, () => empty)
}
