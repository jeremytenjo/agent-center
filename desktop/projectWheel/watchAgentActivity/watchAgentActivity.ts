import { projectDataDirectory } from '../../../src/core/storage/projectDataDirectory/projectDataDirectory'
import { watch, type FSWatcher } from 'node:fs'
import path from 'node:path'

/**
 * Watches each project's agent runtime journals and reports, debounced, when
 * one changes. The wheel watches only while it is open; a project without a
 * journal folder yet is simply not watched.
 */
export function watchAgentActivity(props: {
  roots: string[]
  onChange: () => void
  debounceMs?: number
}): { close: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  const changed = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(props.onChange, props.debounceMs ?? 150)
  }
  const watchers = props.roots.flatMap((root): FSWatcher[] => {
    try {
      const watcher = watch(
        path.join(projectDataDirectory({ root: root }), 'agent-runtime'),
        changed,
      )
      watcher.on('error', () => watcher.close())
      return [watcher]
    } catch {
      return []
    }
  })
  return {
    close: () => {
      if (timer) clearTimeout(timer)
      watchers.forEach((watcher) => watcher.close())
    },
  }
}
