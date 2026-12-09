/**
 * Notices a command that finished between two foreground process checks.
 *
 * The terminal reports its foreground process from a `ps` poll every few
 * seconds, so a command that runs for less than that (a short npm script) is
 * never seen and its end never reported. A command line sent in one piece, as
 * the NPM Scripts panel sends one, is tracked from the moment the shell
 * accepts it: the shell echoes the command and then a line break. If the
 * shell is back in front a moment later and the command's process was never
 * seen, the command already finished.
 */

export type PendingCommand = {
  /** The command's first word, which the shell echoes when it reads the line. */
  word: string
  /** Plain output since the command was sent, while waiting for the echo. */
  output: string
  sentAt: number
  /** When the shell echoed the command and the line break that runs it. */
  acceptedAt?: number
  /** The command's process was seen in front, so the regular tracking reports its end. */
  seen: boolean
}

/** How long after the shell accepts a command its process must have started. */
export const COMMAND_SETTLE_MS = 300
/** A command the shell never accepted stops being tracked after this long. */
const ACCEPT_TIMEOUT_MS = 30_000

// CSI and OSC sequences, and single-character escapes such as charset switches.
const escapeSequences =
  // eslint-disable-next-line no-control-regex
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[()][0-9A-Za-z]|\u001b[=>78]/g

/** Starts tracking input that holds a whole command line, or returns null. */
export function startCommand(props: {
  data: string
  now: number
}): PendingCommand | null {
  const end = props.data.search(/[\r\n]/)
  if (end < 0) return null
  const word = props.data.slice(0, end).trim().split(/\s+/)[0] ?? ''
  if (!word) return null
  return { word, output: '', sentAt: props.now, seen: false }
}

/** Records terminal output, marking the command accepted once the shell echoes it and starts it. */
export function noteCommandOutput(props: {
  command: PendingCommand
  data: string
  now: number
}): { command: PendingCommand; accepted: boolean } {
  if (props.command.acceptedAt !== undefined)
    return { command: props.command, accepted: false }
  const output = (props.command.output + props.data.replace(escapeSequences, '')).slice(
    -4_000,
  )
  const echoed = output.indexOf(props.command.word)
  const accepted =
    echoed >= 0 && /[\r\n]/.test(output.slice(echoed + props.command.word.length))
  return {
    command: { ...props.command, output, ...(accepted ? { acceptedAt: props.now } : {}) },
    accepted,
  }
}

/**
 * Applies a foreground check. `finished` means the command ended unseen, so
 * the caller reports the foreground as idle; `command` is what to keep tracking.
 */
export function resolveCommand(props: {
  command: PendingCommand
  title: string | null
  now: number
}): { command: PendingCommand | null; finished: boolean } {
  if (props.title) return { command: { ...props.command, seen: true }, finished: false }
  if (props.command.seen) return { command: null, finished: false }
  if (props.command.acceptedAt === undefined)
    return {
      command:
        props.now - props.command.sentAt > ACCEPT_TIMEOUT_MS ? null : props.command,
      finished: false,
    }
  if (props.now - props.command.acceptedAt < COMMAND_SETTLE_MS)
    return { command: props.command, finished: false }
  return { command: null, finished: true }
}
