import { execFile } from 'node:child_process'

import {
  findForegroundProcess,
  parseProcessList,
} from '../../foregroundProcess/foregroundProcess'
import { resolveCommand } from '../../commandCompletion/commandCompletion'
import { trackTerminalProcess } from '../../processActivity/processActivity'
import { sendToClients, type TerminalSessions } from '../terminalSession/terminalSession'

/**
 * Checks what each watched terminal's foreground process is, at most one
 * `ps` at a time, and tells its clients when that changes.
 */
export function createTerminalProcessPoller(sessions: TerminalSessions): () => void {
  let running = false
  return () => {
    if (
      process.platform === 'win32' ||
      running ||
      ![...sessions.values()].some((session) => session.clients.size > 0)
    )
      return
    running = true
    execFile(
      'ps',
      ['-axo', 'pid=,ppid=,pgid=,tpgid=,tty=,command='],
      { timeout: 5000, maxBuffer: 4_000_000 },
      (error, output) => {
        running = false
        if (error) return
        const { processes } = parseProcessList({ output })
        sessions.forEach((session) => {
          if (!session.clients.size) return
          const { title } = findForegroundProcess({
            processes,
            pid: session.terminal.pid,
            screenName: session.screenName,
          })
          if (session.command) {
            const resolved = resolveCommand({
              command: session.command,
              title,
              now: Date.now(),
            })
            session.command = resolved.command ?? undefined
            // It ran and ended between checks: report the idle shell so
            // the run is over, though its process was never seen.
            if (resolved.finished) {
              session.activity = { title: null, longRunning: false }
              sendToClients({
                session,
                message: { type: 'process', title: null, longRunning: false },
              })
              return
            }
          }
          const { activity, changed } = trackTerminalProcess({
            previous: session.activity,
            title,
            now: Date.now(),
          })
          // Report the first idle check when no command is pending so
          // reattached script tabs learn the shell is already at its prompt.
          const initialIdle = !session.activity && !session.command
          if (!changed && !initialIdle) return
          session.activity = activity
          sendToClients({
            session,
            message: {
              type: 'process',
              title: activity.title,
              longRunning: activity.longRunning,
            },
          })
        })
      },
    )
  }
}
