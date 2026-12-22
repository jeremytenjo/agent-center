import { projectStorageKey } from '@agent-center/utils/project/projectStorage/projectStorage'

export const COMMAND_BAR_RECENTS_KEY = 'agent-center.command-bar-recents'
export const COMMAND_BAR_RECENTS_LIMIT = 5

type RecentsStorage = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): RecentsStorage | null {
  return typeof window === 'undefined' ? null : window.localStorage
}

/** Most recent first, unique, bounded. Unknown ids are dropped by the caller. */
export function pushCommandBarRecent(props: {
  recents: string[]
  commandId: string
  limit?: number
}): string[] {
  const limit = props.limit ?? COMMAND_BAR_RECENTS_LIMIT
  return [props.commandId, ...props.recents.filter((id) => id !== props.commandId)].slice(
    0,
    limit,
  )
}

/** Recents are scoped to the open project so each repository keeps its own list. */
export function readCommandBarRecents(
  props: { storage?: RecentsStorage | null } = {},
): string[] {
  const storage = props.storage === undefined ? defaultStorage() : props.storage
  if (!storage) return []
  try {
    const value: unknown = JSON.parse(
      storage.getItem(projectStorageKey({ key: COMMAND_BAR_RECENTS_KEY })) ?? '[]',
    )
    if (!Array.isArray(value)) return []
    return [...new Set(value.filter((id): id is string => typeof id === 'string'))].slice(
      0,
      COMMAND_BAR_RECENTS_LIMIT,
    )
  } catch {
    return []
  }
}

export function recordCommandBarRecent(props: {
  commandId: string
  storage?: RecentsStorage | null
}): string[] {
  const storage = props.storage === undefined ? defaultStorage() : props.storage
  const next = pushCommandBarRecent({
    recents: readCommandBarRecents({ storage }),
    commandId: props.commandId,
  })
  try {
    storage?.setItem(
      projectStorageKey({ key: COMMAND_BAR_RECENTS_KEY }),
      JSON.stringify(next),
    )
  } catch {
    /* Recents stay in memory for this session. */
  }
  return next
}
