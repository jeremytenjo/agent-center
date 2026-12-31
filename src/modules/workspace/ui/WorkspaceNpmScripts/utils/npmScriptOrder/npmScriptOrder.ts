import { projectStorageKey } from '../../../../../../utils/project/projectStorage/projectStorage'

export type NpmScript = { name: string; command: string }

type ScriptStorage = Pick<Storage, 'getItem' | 'setItem'>

const PIN_STORAGE_KEY = 'agent-center.npm-pinned-scripts'
const RECENT_STORAGE_KEY = 'agent-center.npm-recent-scripts'
const RECENT_SCRIPTS_LIMIT = 50

const recentListeners = new Set<() => void>()

function defaultStorage(): ScriptStorage | null {
  return typeof window === 'undefined' ? null : window.localStorage
}

export function subscribeRecentScripts(props: { listener: () => void }): {
  unsubscribe: () => void
} {
  recentListeners.add(props.listener)
  return {
    unsubscribe: () => {
      recentListeners.delete(props.listener)
    },
  }
}

export function readPinnedScripts(props: { storage?: ScriptStorage | null } = {}): {
  pinned: Set<string>
} {
  const storage = props.storage === undefined ? defaultStorage() : props.storage
  if (!storage) return { pinned: new Set() }
  try {
    const value: unknown = JSON.parse(
      storage.getItem(projectStorageKey({ key: PIN_STORAGE_KEY })) ?? '[]',
    )
    if (!Array.isArray(value)) return { pinned: new Set() }
    return {
      pinned: new Set(value.filter((name): name is string => typeof name === 'string')),
    }
  } catch {
    return { pinned: new Set() }
  }
}

export function writePinnedScripts(props: {
  pinned: Set<string>
  storage?: ScriptStorage | null
}): { saved: boolean } {
  const storage = props.storage === undefined ? defaultStorage() : props.storage
  if (!storage) return { saved: false }
  try {
    storage.setItem(
      projectStorageKey({ key: PIN_STORAGE_KEY }),
      JSON.stringify([...props.pinned]),
    )
    return { saved: true }
  } catch {
    return { saved: false }
  }
}

export function readRecentScripts(props: { storage?: ScriptStorage | null } = {}): {
  recents: string[]
} {
  const storage = props.storage === undefined ? defaultStorage() : props.storage
  if (!storage) return { recents: [] }
  try {
    const value: unknown = JSON.parse(
      storage.getItem(projectStorageKey({ key: RECENT_STORAGE_KEY })) ?? '[]',
    )
    if (!Array.isArray(value)) return { recents: [] }
    return {
      recents: [
        ...new Set(value.filter((name): name is string => typeof name === 'string')),
      ].slice(0, RECENT_SCRIPTS_LIMIT),
    }
  } catch {
    return { recents: [] }
  }
}

export function recordRecentScript(props: {
  name: string
  storage?: ScriptStorage | null
}): { recents: string[] } {
  const storage = props.storage === undefined ? defaultStorage() : props.storage
  const current = readRecentScripts({ storage }).recents
  const recents = [props.name, ...current.filter((entry) => entry !== props.name)].slice(
    0,
    RECENT_SCRIPTS_LIMIT,
  )
  try {
    storage?.setItem(
      projectStorageKey({ key: RECENT_STORAGE_KEY }),
      JSON.stringify(recents),
    )
  } catch {
    /* Recents stay in memory for this session when storage is unavailable. */
  }
  recentListeners.forEach((listener) => listener())
  return { recents }
}

/** Orders scripts with pinned first, then most recently selected first, preserving package order for ties. */
export function sortNpmScripts(props: {
  scripts: NpmScript[]
  pinned: Set<string>
  recents: string[]
}): { scripts: NpmScript[] } {
  const recentIndex = new Map<string, number>()
  props.recents.forEach((name, index) => {
    if (!recentIndex.has(name)) recentIndex.set(name, index)
  })
  const scripts = [...props.scripts].sort((left, right) => {
    const pinDiff =
      Number(props.pinned.has(right.name)) - Number(props.pinned.has(left.name))
    if (pinDiff !== 0) return pinDiff
    const leftRecent = recentIndex.get(left.name)
    const rightRecent = recentIndex.get(right.name)
    if (leftRecent !== undefined || rightRecent !== undefined) {
      if (leftRecent === undefined) return 1
      if (rightRecent === undefined) return -1
      return leftRecent - rightRecent
    }
    return 0
  })
  return { scripts }
}

export type NpmScriptGroup = 'pinned' | 'recent' | 'other'

/** The list labels, in the order `sortNpmScripts` puts the groups. */
export const NPM_SCRIPT_GROUP_LABELS: Record<NpmScriptGroup, string> = {
  pinned: 'Pinned',
  recent: 'Recent',
  other: 'Other scripts',
}

/** Which group a script is listed in: pinned first, then recent, then the rest. */
export function npmScriptGroup(props: {
  script: NpmScript
  pinned: Set<string>
  recents: string[]
}): NpmScriptGroup {
  if (props.pinned.has(props.script.name)) return 'pinned'
  return props.recents.includes(props.script.name) ? 'recent' : 'other'
}

/**
 * The label to show above the visible script at `index`: its group's, when it
 * starts a group. Labels appear only once some script is pinned or recent, so
 * there are groups to tell apart.
 */
export function npmScriptGroupHeading(props: {
  scripts: NpmScript[]
  visible: NpmScript[]
  index: number
  pinned: Set<string>
  recents: string[]
}): { heading: string | null } {
  const { pinned, recents } = props
  const groupOf = (script: NpmScript) => npmScriptGroup({ script, pinned, recents })
  if (props.scripts.every((script) => groupOf(script) === 'other'))
    return { heading: null }
  const script = props.visible[props.index]
  if (!script) return { heading: null }
  const previous = props.visible[props.index - 1]
  const group = groupOf(script)
  return {
    heading:
      previous && groupOf(previous) === group ? null : NPM_SCRIPT_GROUP_LABELS[group],
  }
}
