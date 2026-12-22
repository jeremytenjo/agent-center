import { desktopBridge } from '../../../../utils/host/host/host'

export const DEFAULT_BROWSER_PROFILE_ID = 'default'
export const ISOLATED_BROWSER_PROFILE_ID = 'isolated'

export type BrowserProfileItem = {
  id: string
  name: string
}

export type BrowserProfilesState = {
  activeProfileId: string
  profiles: BrowserProfileItem[]
  loaded: boolean
  generation: number
}

const listeners = new Set<() => void>()
let state: BrowserProfilesState = {
  activeProfileId: DEFAULT_BROWSER_PROFILE_ID,
  profiles: [],
  loaded: false,
  generation: 0,
}
let loading: Promise<void> | undefined
let subscribedBridge = false

function normalizeSnapshot(raw: unknown): {
  activeProfileId: string
  profiles: BrowserProfileItem[]
} | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const activeProfileId =
    typeof record.activeProfileId === 'string' && record.activeProfileId.trim()
      ? record.activeProfileId.trim()
      : DEFAULT_BROWSER_PROFILE_ID
  const profiles: BrowserProfileItem[] = []
  if (Array.isArray(record.profiles)) {
    record.profiles.forEach((entry) => {
      if (!entry || typeof entry !== 'object') return
      const item = entry as Record<string, unknown>
      if (typeof item.id === 'string' && typeof item.name === 'string') {
        profiles.push({ id: item.id, name: item.name })
      }
    })
  }
  return { activeProfileId, profiles }
}

function publish(props: {
  activeProfileId: string
  profiles: BrowserProfileItem[]
  bumpOnProfileChange: boolean
}): void {
  const profileChanged =
    props.bumpOnProfileChange &&
    state.loaded &&
    props.activeProfileId !== state.activeProfileId
  state = {
    activeProfileId: props.activeProfileId,
    profiles: props.profiles,
    loaded: true,
    generation: profileChanged ? state.generation + 1 : state.generation,
  }
  listeners.forEach((listener) => listener())
}

function ensureBridgeSubscription(): void {
  if (subscribedBridge || typeof window === 'undefined') return
  const bridge = desktopBridge()
  if (!bridge?.onBrowserProfilesChanged) return
  subscribedBridge = true
  bridge.onBrowserProfilesChanged((raw) => {
    const normalized = normalizeSnapshot(raw)
    if (!normalized) return
    publish({
      activeProfileId: normalized.activeProfileId,
      profiles: normalized.profiles,
      bumpOnProfileChange: true,
    })
  })
}

export function subscribeBrowserProfiles(listener: () => void): () => void {
  ensureBridgeSubscription()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getBrowserProfilesSnapshot(): BrowserProfilesState {
  ensureBridgeSubscription()
  return state
}

export function loadBrowserProfiles(): Promise<void> {
  ensureBridgeSubscription()
  if (loading) return loading
  const bridge = desktopBridge()
  if (!bridge?.loadBrowserProfiles) return Promise.resolve()
  loading = bridge
    .loadBrowserProfiles()
    .then((raw) => {
      const normalized = normalizeSnapshot(raw)
      if (!normalized) return
      publish({
        activeProfileId: normalized.activeProfileId,
        profiles: normalized.profiles,
        bumpOnProfileChange: false,
      })
    })
    .catch(() => {
      loading = undefined
    })
  return loading
}

export async function selectBrowserProfile(props: { profileId: string }): Promise<void> {
  const bridge = desktopBridge()
  if (!bridge?.selectBrowserProfile) return
  const raw = await bridge.selectBrowserProfile(props.profileId)
  const normalized = normalizeSnapshot(raw)
  if (!normalized) return
  publish({
    activeProfileId: normalized.activeProfileId,
    profiles: normalized.profiles,
    bumpOnProfileChange: true,
  })
}

export async function createBrowserProfile(props: {
  name: string
  select?: boolean
}): Promise<void> {
  const bridge = desktopBridge()
  if (!bridge?.createBrowserProfile) return
  const result = await bridge.createBrowserProfile(props.name, props.select ?? true)
  const normalized = normalizeSnapshot(result?.snapshot)
  if (!normalized) return
  publish({
    activeProfileId: normalized.activeProfileId,
    profiles: normalized.profiles,
    bumpOnProfileChange: true,
  })
}

export async function deleteBrowserProfile(props: { profileId: string }): Promise<void> {
  const bridge = desktopBridge()
  if (!bridge?.deleteBrowserProfile) return
  const raw = await bridge.deleteBrowserProfile(props.profileId)
  const normalized = normalizeSnapshot(raw)
  if (!normalized) return
  publish({
    activeProfileId: normalized.activeProfileId,
    profiles: normalized.profiles,
    bumpOnProfileChange: true,
  })
}

export function browserProfileLabel(props: { state: BrowserProfilesState }): {
  label: string
  isDefault: boolean
} {
  if (props.state.activeProfileId === DEFAULT_BROWSER_PROFILE_ID) {
    return { label: 'Default', isDefault: true }
  }
  if (props.state.activeProfileId === ISOLATED_BROWSER_PROFILE_ID) {
    return { label: 'Isolated', isDefault: false }
  }
  const match = props.state.profiles.find(
    (profile) => profile.id === props.state.activeProfileId,
  )
  return {
    label: match?.name ?? 'Default',
    isDefault: !match,
  }
}
