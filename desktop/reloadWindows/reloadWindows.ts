import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** How long a restart may take before its saved windows are ignored. */
const FRESH_FOR_MS = 5 * 60_000

const file = (props: { userData: string }) =>
  path.join(props.userData, 'reload-windows.json')

/** Remembers the open project windows so Reload brings them back after the restart. */
export function saveReloadWindows(props: {
  userData: string
  projects: string[]
  now?: number
}): void {
  writeFileSync(
    file(props),
    JSON.stringify({
      at: props.now ?? Date.now(),
      projects: [...new Set(props.projects)],
    }),
  )
}

/** Reads and forgets the windows a Reload saved; stale or invalid files open nothing. */
export function takeReloadWindows(props: { userData: string; now?: number }): {
  projects: string[]
} {
  let raw: string
  try {
    raw = readFileSync(file(props), 'utf8')
  } catch {
    return { projects: [] }
  }
  rmSync(file(props), { force: true })
  try {
    const parsed = JSON.parse(raw) as { at?: unknown; projects?: unknown }
    const fresh =
      typeof parsed.at === 'number' &&
      (props.now ?? Date.now()) - parsed.at < FRESH_FOR_MS
    return {
      projects:
        fresh && Array.isArray(parsed.projects)
          ? parsed.projects.filter((item): item is string => typeof item === 'string')
          : [],
    }
  } catch {
    return { projects: [] }
  }
}
