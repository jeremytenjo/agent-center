const LIFELINE_KEY = Symbol.for('agent-center.host-lifeline')

type LifelineHolder = { [LIFELINE_KEY]?: true }

/** Whether the desktop host that started this server has gone. */
export function hostGone(props: { hostPid: number; parentPid: number }): boolean {
  return props.parentPid !== props.hostPid
}

/**
 * Stops a project server the desktop started once that app is gone.
 *
 * The app stops its servers when it quits, restarts or closes a window, but a
 * crash, a force quit or an `app.exit` path that skips the stop leaves them
 * running in their own process group, reparented to launchd, holding a port
 * and their project's database. The server compares its parent with
 * `AGENT_CENTER_HOST_PID` every two seconds and, once they differ, ends its
 * process group with SIGTERM: what the app's own stop sends, so Vite closes and
 * the server's close hooks stop the previews and dev servers it started. A
 * second timer exits outright if that stalls. Runs once per process, because
 * Vite can evaluate the API module again when it restarts. Agents keep running:
 * they belong to the runtime supervisor, which outlives the app by design.
 */
export function watchHostLifeline(
  props: {
    env?: NodeJS.ProcessEnv
    parentPid?: () => number
    end?: () => void
    intervalMs?: number
  } = {},
): { watching: boolean } {
  const env = props.env ?? process.env
  const hostPid = Number(env.AGENT_CENTER_HOST_PID)
  delete env.AGENT_CENTER_HOST_PID
  const holder = globalThis as LifelineHolder
  if (holder[LIFELINE_KEY]) return { watching: true }
  if (
    env.AGENT_CENTER_DESKTOP !== '1' ||
    process.platform === 'win32' ||
    !Number.isInteger(hostPid) ||
    hostPid <= 1
  )
    return { watching: false }
  holder[LIFELINE_KEY] = true
  const parentPid = props.parentPid ?? (() => process.ppid)
  const end = props.end ?? endProcessGroup
  const timer = setInterval(() => {
    if (!hostGone({ hostPid, parentPid: parentPid() })) return
    clearInterval(timer)
    end()
  }, props.intervalMs ?? 2000)
  timer.unref()
  return { watching: true }
}

function endProcessGroup(): void {
  const deadline = setTimeout(() => process.exit(0), 10_000)
  deadline.unref()
  try {
    // The desktop starts each server detached, as its own process group leader.
    process.kill(-process.pid, 'SIGTERM')
  } catch {
    process.kill(process.pid, 'SIGTERM')
  }
}
