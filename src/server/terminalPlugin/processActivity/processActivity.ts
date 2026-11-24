import { basename } from 'node:path'

const LONG_RUNNING_AFTER_MS = 2000

// Editors, pagers, and monitors own the terminal without being background work.
const interactiveCommands = new Set([
  'vi',
  'vim',
  'nvim',
  'nano',
  'pico',
  'emacs',
  'less',
  'more',
  'most',
  'man',
  'top',
  'htop',
  'btop',
  'atop',
  'fzf',
  'tig',
  'lazygit',
])

export type TerminalProcessActivity = {
  title: string | null
  startedAt?: number
  longRunning: boolean
}

function isInteractive(props: { title: string }): { interactive: boolean } {
  const parts = props.title.trim().split(/\s+/)
  return {
    interactive: interactiveCommands.has(basename(parts[0] ?? '').toLowerCase()),
  }
}

export function trackTerminalProcess(props: {
  previous?: TerminalProcessActivity
  title: string | null
  now: number
}): { activity: TerminalProcessActivity; changed: boolean } {
  if (!props.title)
    return {
      activity: { title: null, longRunning: false },
      changed: Boolean(
        props.previous && (props.previous.title !== null || props.previous.longRunning),
      ),
    }
  if (props.previous?.title === props.title && props.previous.startedAt !== undefined) {
    const longRunning =
      !isInteractive({ title: props.title }).interactive &&
      props.now - props.previous.startedAt >= LONG_RUNNING_AFTER_MS
    return {
      activity: {
        title: props.title,
        startedAt: props.previous.startedAt,
        longRunning,
      },
      changed: props.previous.longRunning !== longRunning,
    }
  }
  return {
    activity: { title: props.title, startedAt: props.now, longRunning: false },
    changed: true,
  }
}
