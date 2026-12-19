import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { projectIsolation } from '../projects/projectIsolation/projectIsolation'

export const DEFAULT_BROWSER_PROFILE_ID = 'default'
export const ISOLATED_BROWSER_PROFILE_ID = 'isolated'
export const SHARED_PREVIEW_PARTITION = 'persist:agent-center-preview'

const MAX_CUSTOM_PROFILES = 20
const MAX_PROFILE_NAME_LENGTH = 40

export type BrowserProfile = {
  id: string
  name: string
}

export type BrowserProfilesStore = {
  profiles: BrowserProfile[]
  projectProfiles: Record<string, string>
}

export type BrowserProfilesSnapshot = {
  activeProfileId: string
  profiles: BrowserProfile[]
}

const RESERVED_NAMES = new Set(['default', 'isolated'])

export function browserProfilesFile(props: { userData: string }): { file: string } {
  return { file: path.join(props.userData, 'browser-profiles.json') }
}

function emptyStore(): BrowserProfilesStore {
  return { profiles: [], projectProfiles: {} }
}

function normalizeStore(raw: unknown): BrowserProfilesStore {
  if (!raw || typeof raw !== 'object') return emptyStore()
  const record = raw as Record<string, unknown>
  const seenIds = new Set<string>([
    DEFAULT_BROWSER_PROFILE_ID,
    ISOLATED_BROWSER_PROFILE_ID,
  ])
  const profiles: BrowserProfile[] = []
  if (Array.isArray(record.profiles)) {
    record.profiles.forEach((entry) => {
      if (!entry || typeof entry !== 'object') return
      const candidate = entry as Record<string, unknown>
      const id = typeof candidate.id === 'string' ? candidate.id.trim() : ''
      const name = typeof candidate.name === 'string' ? candidate.name.trim() : ''
      if (!id || !name || seenIds.has(id)) return
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return
      seenIds.add(id)
      profiles.push({ id, name: name.slice(0, MAX_PROFILE_NAME_LENGTH) })
    })
  }
  const projectProfiles: Record<string, string> = {}
  if (record.projectProfiles && typeof record.projectProfiles === 'object') {
    Object.entries(record.projectProfiles as Record<string, unknown>).forEach(
      ([project, profileId]) => {
        if (!project || typeof profileId !== 'string') return
        if (profileId === DEFAULT_BROWSER_PROFILE_ID) return
        if (profileId === ISOLATED_BROWSER_PROFILE_ID || seenIds.has(profileId)) {
          projectProfiles[project] = profileId
        }
      },
    )
  }
  return { profiles, projectProfiles }
}

export function readBrowserProfiles(props: { userData: string }): {
  store: BrowserProfilesStore
} {
  const { file } = browserProfilesFile({ userData: props.userData })
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return { store: normalizeStore(parsed) }
  } catch {
    return { store: emptyStore() }
  }
}

export function writeBrowserProfiles(props: {
  userData: string
  store: BrowserProfilesStore
}): { file: string } {
  const { file } = browserProfilesFile({ userData: props.userData })
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(props.store, null, 2), 'utf8')
  return { file }
}

export function activeBrowserProfileId(props: {
  store: BrowserProfilesStore
  project: string
}): { profileId: string } {
  if (!props.project) return { profileId: DEFAULT_BROWSER_PROFILE_ID }
  const assigned = props.store.projectProfiles[props.project]
  if (!assigned || assigned === DEFAULT_BROWSER_PROFILE_ID) {
    return { profileId: DEFAULT_BROWSER_PROFILE_ID }
  }
  if (assigned === ISOLATED_BROWSER_PROFILE_ID) {
    return { profileId: ISOLATED_BROWSER_PROFILE_ID }
  }
  const exists = props.store.profiles.some((profile) => profile.id === assigned)
  return { profileId: exists ? assigned : DEFAULT_BROWSER_PROFILE_ID }
}

export function resolveBrowserProfilePartition(props: {
  userData: string
  project: string
  profileId: string
}): { partition: string } {
  if (props.profileId === ISOLATED_BROWSER_PROFILE_ID) {
    return {
      partition: projectIsolation({
        userData: props.userData,
        project: props.project,
      }).previewPartition,
    }
  }
  if (
    props.profileId === DEFAULT_BROWSER_PROFILE_ID ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(props.profileId)
  ) {
    return { partition: SHARED_PREVIEW_PARTITION }
  }
  return { partition: `persist:agent-center-preview-profile-${props.profileId}` }
}

export function projectPreviewPartition(props: { userData: string; project: string }): {
  partition: string
  profileId: string
} {
  const { store } = readBrowserProfiles({ userData: props.userData })
  const { profileId } = activeBrowserProfileId({ store, project: props.project })
  const { partition } = resolveBrowserProfilePartition({
    userData: props.userData,
    project: props.project,
    profileId,
  })
  return { partition, profileId }
}

export function readBrowserProfilesSnapshot(props: {
  userData: string
  project: string
}): { snapshot: BrowserProfilesSnapshot } {
  const { store } = readBrowserProfiles({ userData: props.userData })
  const { profileId } = activeBrowserProfileId({ store, project: props.project })
  return {
    snapshot: {
      activeProfileId: profileId,
      profiles: store.profiles,
    },
  }
}

export function selectProjectBrowserProfile(props: {
  userData: string
  project: string
  profileId: string
}): { snapshot: BrowserProfilesSnapshot; changed: boolean } {
  const { store } = readBrowserProfiles({ userData: props.userData })
  const valid =
    props.profileId === DEFAULT_BROWSER_PROFILE_ID ||
    props.profileId === ISOLATED_BROWSER_PROFILE_ID ||
    store.profiles.some((profile) => profile.id === props.profileId)
  if (!valid) throw new Error('Browser profile not found.')
  const previous = activeBrowserProfileId({ store, project: props.project }).profileId
  const nextProjectProfiles = { ...store.projectProfiles }
  if (props.project) {
    if (props.profileId === DEFAULT_BROWSER_PROFILE_ID) {
      delete nextProjectProfiles[props.project]
    } else {
      nextProjectProfiles[props.project] = props.profileId
    }
  }
  const nextStore: BrowserProfilesStore = {
    profiles: store.profiles,
    projectProfiles: nextProjectProfiles,
  }
  writeBrowserProfiles({ userData: props.userData, store: nextStore })
  return {
    snapshot: {
      activeProfileId: props.project ? props.profileId : DEFAULT_BROWSER_PROFILE_ID,
      profiles: nextStore.profiles,
    },
    changed: previous !== (props.project ? props.profileId : DEFAULT_BROWSER_PROFILE_ID),
  }
}

export function createBrowserProfile(props: {
  userData: string
  project: string
  name: string
  select?: boolean
}): { profile: BrowserProfile; snapshot: BrowserProfilesSnapshot; changed: boolean } {
  const trimmed = props.name.trim()
  if (!trimmed) throw new Error('Enter a profile name.')
  if (trimmed.length > MAX_PROFILE_NAME_LENGTH) {
    throw new Error(
      `Profile name must be ${MAX_PROFILE_NAME_LENGTH} characters or fewer.`,
    )
  }
  const lower = trimmed.toLowerCase()
  if (RESERVED_NAMES.has(lower)) {
    throw new Error(`"${trimmed}" is a built-in profile name.`)
  }
  const { store } = readBrowserProfiles({ userData: props.userData })
  if (store.profiles.length >= MAX_CUSTOM_PROFILES) {
    throw new Error(`You can create up to ${MAX_CUSTOM_PROFILES} custom profiles.`)
  }
  if (store.profiles.some((profile) => profile.name.toLowerCase() === lower)) {
    throw new Error(`A profile named "${trimmed}" already exists.`)
  }
  const profile: BrowserProfile = {
    id: randomUUID(),
    name: trimmed,
  }
  const previous = activeBrowserProfileId({ store, project: props.project }).profileId
  const nextProjectProfiles = { ...store.projectProfiles }
  const shouldSelect = props.select !== false && Boolean(props.project)
  if (shouldSelect) nextProjectProfiles[props.project] = profile.id
  const nextStore: BrowserProfilesStore = {
    profiles: [...store.profiles, profile],
    projectProfiles: nextProjectProfiles,
  }
  writeBrowserProfiles({ userData: props.userData, store: nextStore })
  const activeProfileId = shouldSelect ? profile.id : previous
  return {
    profile,
    snapshot: {
      activeProfileId,
      profiles: nextStore.profiles,
    },
    changed: previous !== activeProfileId,
  }
}

export function deleteBrowserProfile(props: {
  userData: string
  project: string
  profileId: string
}): {
  snapshot: BrowserProfilesSnapshot
  partition: string
  affectedProjects: string[]
} {
  if (
    props.profileId === DEFAULT_BROWSER_PROFILE_ID ||
    props.profileId === ISOLATED_BROWSER_PROFILE_ID
  ) {
    throw new Error('Built-in profiles cannot be deleted.')
  }
  const { store } = readBrowserProfiles({ userData: props.userData })
  const existing = store.profiles.find((profile) => profile.id === props.profileId)
  if (!existing) throw new Error('Browser profile not found.')
  const affectedProjects: string[] = []
  const nextProjectProfiles: Record<string, string> = {}
  Object.entries(store.projectProfiles).forEach(([project, assigned]) => {
    if (assigned === props.profileId) affectedProjects.push(project)
    else nextProjectProfiles[project] = assigned
  })
  const nextStore: BrowserProfilesStore = {
    profiles: store.profiles.filter((profile) => profile.id !== props.profileId),
    projectProfiles: nextProjectProfiles,
  }
  writeBrowserProfiles({ userData: props.userData, store: nextStore })
  const { partition } = resolveBrowserProfilePartition({
    userData: props.userData,
    project: props.project,
    profileId: props.profileId,
  })
  const { profileId } = activeBrowserProfileId({
    store: nextStore,
    project: props.project,
  })
  return {
    snapshot: {
      activeProfileId: profileId,
      profiles: nextStore.profiles,
    },
    partition,
    affectedProjects,
  }
}
