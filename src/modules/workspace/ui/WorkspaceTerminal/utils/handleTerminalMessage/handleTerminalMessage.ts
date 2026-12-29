import type { Terminal } from '@xterm/xterm'
import {
  startNpmScriptRun,
  stopNpmScriptRun,
} from '../../../../lib/npmScriptRuns/npmScriptRuns'
import {
  clearTerminalActivity,
  setTerminalActivity,
} from '../../../../lib/terminalActivity/terminalActivity'
import { resetPreviewTerminalOutput } from '../../../../lib/previewTerminalOutput/previewTerminalOutput'
import {
  terminalFailureMessage,
  terminalTerminatedMessage,
} from '../../../../core/terminalFailureMessage/terminalFailureMessage'
import { sentCommands } from '../terminalCommands/terminalCommands'
import { renderTerminalText } from '../renderTerminalText/renderTerminalText'

export type TerminalSessionState = {
  disposed: boolean
  reattached: boolean
  awaitingReattachProcess: boolean
  outputBuffer: string
  ranProcess: boolean
}

export type TerminalSession = {
  props: { sessionKey: string; script?: string; preview?: boolean }
  workspaceId: string
  sessionId: string
  command?: string
  terminal: Terminal
  state: TerminalSessionState
  setError: (update: string | ((current: string) => string)) => void
  setTerminated: (terminated: boolean) => void
  onProcessChange: (title: string | null) => void
  /** Shows the message and reports it as a failed preview start. */
  fail: (text: string) => void
  scheduleCommand: () => void
  publishPreviewOutput: () => void
}

/** Applies one message from the terminal server to the terminal and its run state. */
export function handleTerminalMessage(props: {
  session: TerminalSession
  // oxlint-disable-next-line no-explicit-any -- parsed JSON from the terminal server
  message: any
}): void {
  const { session, message } = props
  const { state, workspaceId } = session
  if (message.type === 'session') {
    state.reattached = message.reattached === true
    state.awaitingReattachProcess = state.reattached
    // The server replays a reattached session's history next, so the
    // preview output always starts from this session's own output.
    if (session.props.preview) resetPreviewTerminalOutput({ workspaceId })
    if (!state.reattached && session.command && !sentCommands.has(session.sessionId))
      session.scheduleCommand()
  }
  if (message.type === 'data') {
    session.terminal.write(
      message.data,
      session.props.preview ? session.publishPreviewOutput : undefined,
    )
    state.outputBuffer = (state.outputBuffer + message.data).slice(-50_000)
  }
  if (
    message.type === 'process' &&
    (typeof message.title === 'string' || message.title === null)
  ) {
    // A script stopped at the prompt (Ctrl-C) leaves the shell open, so
    // no exit arrives. Its foreground process ending is the end of the run.
    // On reattach, wait for the server's process state before marking a
    // script running, and clear any stale run when the shell is already idle.
    if (typeof message.title === 'string') {
      if (state.awaitingReattachProcess && session.props.script)
        startNpmScriptRun({
          script: session.props.script,
          panelId: session.props.sessionKey,
          workspaceId,
          startedAt: Date.now(),
        })
      state.awaitingReattachProcess = false
      state.ranProcess = true
    } else if (
      (state.ranProcess || state.awaitingReattachProcess) &&
      session.props.script
    ) {
      stopNpmScriptRun(session.props.sessionKey, workspaceId)
      state.awaitingReattachProcess = false
    } else {
      state.awaitingReattachProcess = false
    }
    session.onProcessChange(message.title)
    setTerminalActivity({
      workspaceId,
      panelId: session.props.sessionKey,
      title: message.title,
      longRunning: message.longRunning === true,
    })
  }
  if (message.type === 'error') {
    const text =
      typeof message.message === 'string'
        ? message.message
        : 'The dev command failed to start.'
    session.fail(text)
  }
  if (message.type === 'terminated') {
    session.setTerminated(true)
    sentCommands.delete(session.sessionId)
    session.onProcessChange(null)
    clearTerminalActivity({ workspaceId, panelId: session.props.sessionKey })
    stopNpmScriptRun(session.props.sessionKey, workspaceId)
    const text = terminalTerminatedMessage({
      at: typeof message.terminatedAt === 'string' ? message.terminatedAt : undefined,
    })
    session.fail(text)
  }
  if (message.type === 'exit') {
    if (state.disposed) return
    sentCommands.delete(session.sessionId)
    session.onProcessChange(null)
    clearTerminalActivity({ workspaceId, panelId: session.props.sessionKey })
    stopNpmScriptRun(session.props.sessionKey, workspaceId)
    const output =
      typeof message.output === 'string' && message.output
        ? message.output
        : state.outputBuffer
    const exitCode = typeof message.exitCode === 'number' ? message.exitCode : undefined
    if (message.terminated === true) session.setTerminated(true)
    // Replay the output through a terminal so redraws read as they looked.
    const shown =
      message.terminated === true
        ? Promise.resolve(terminalTerminatedMessage({}))
        : renderTerminalText({ output, cols: session.terminal.cols })
            .then((rendered) => rendered.text)
            .catch(() => output)
            .then((plain) =>
              terminalFailureMessage({
                output: plain,
                exitCode,
                fallback: 'Terminal session ended.',
              }),
            )
    void shown.then((text) => {
      if (state.disposed) return
      session.fail(text)
    })
  }
}
