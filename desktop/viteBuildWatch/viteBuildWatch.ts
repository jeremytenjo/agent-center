import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync, unwatchFile, watchFile } from 'node:fs'

/**
 * Runs a long-lived build watcher (`vite build --watch`) for Agent Center
 * Preview. Vite reads its config once, so a change to `restartOn` (the Vite
 * config) starts the watcher again; otherwise a config change, such as a new
 * build entry, leaves it rebuilding with the old one or failing on a removed
 * file. `stop` ends the process, so a quitting Preview leaves none behind.
 */
export function startBuildWatch(props: {
  command: string
  args: string[]
  cwd: string
  env?: NodeJS.ProcessEnv
  /** A file whose content change restarts the watcher. */
  restartOn: string
  /** How often to check `restartOn`, in milliseconds. */
  interval?: number
  onRestart?: () => void
}): { stop: () => void; process: () => ChildProcess | undefined } {
  const read = (): string | undefined => {
    try {
      return readFileSync(props.restartOn, 'utf8')
    } catch {
      return undefined
    }
  }
  let stopped = false
  let current: ChildProcess | undefined
  let config = read()
  const start = (): void => {
    current = spawn(props.command, props.args, {
      cwd: props.cwd,
      stdio: 'inherit',
      env: props.env ?? process.env,
    })
  }
  const check = (): void => {
    if (stopped) return
    const next = read()
    if (next === undefined || next === config) return
    config = next
    current?.kill()
    props.onRestart?.()
    start()
  }
  start()
  watchFile(props.restartOn, { interval: props.interval ?? 1000 }, check)
  return {
    process: () => current,
    stop() {
      if (stopped) return
      stopped = true
      unwatchFile(props.restartOn, check)
      current?.kill()
    },
  }
}
