import type { TerminalProcesses } from './terminalProcesses/terminalProcesses'

/**
 * State the terminal plugin shares with the API plugin. The terminal plugin
 * fills it in when it attaches to the server, so the API can list and terminate
 * the project's terminal sessions without owning them.
 */
export type TerminalRuntime = {
  /** Ends every terminal running from a workspace checkout that was removed. */
  stopWorkspace?: (root: string) => void
  processes?: TerminalProcesses
}
