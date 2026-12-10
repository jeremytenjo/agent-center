import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'

import {
  computerUseExecutable,
  readComputerUseSettings,
} from '../../../core/agents/computerUse/computerUse'

/** A turn this old is treated as abandoned so it cannot block restores forever. */
const STALE_TURN_MS = 6 * 60 * 60 * 1000

/**
 * Tracks agent turns so computer use can put parked windows back.
 *
 * Agents park covered browser and Electron windows on a private display while
 * they work in the background. open-computer-use restores them when its host
 * signals the end of a turn, but no agent runtime sends that signal, and the
 * signal (`open-computer-use turn-ended`) is system-wide: it restores every
 * agent's windows. So it is sent only when the last running turn ends.
 */
export function createComputerUseTurns(props: {
  notify: () => void
  now?: () => number
}): { begin: () => { end: () => void } } {
  const now = props.now ?? Date.now
  const active = new Map<string, number>()
  return {
    begin: () => {
      const id = randomUUID()
      active.set(id, now())
      let ended = false
      return {
        end: () => {
          if (ended) return
          ended = true
          active.delete(id)
          const cutoff = now() - STALE_TURN_MS
          for (const [key, startedAt] of active)
            if (startedAt < cutoff) active.delete(key)
          if (!active.size) props.notify()
        },
      }
    },
  }
}

function notifyTurnEnded(): void {
  const env = process.env
  if (env.AGENT_CENTER_DESKTOP !== '1') return
  if (!readComputerUseSettings().settings.enabled) return
  const { executable } = computerUseExecutable({
    home: env.AGENT_CENTER_HOME ?? process.cwd(),
  })
  if (!executable) return
  execFile(executable, ['turn-ended'], { timeout: 10_000 }, () => undefined).unref()
}

const shared = createComputerUseTurns({ notify: notifyTurnEnded })

/** Call when an agent turn starts; call `end` once it settles. */
export function beginComputerUseTurn(): { end: () => void } {
  return shared.begin()
}
