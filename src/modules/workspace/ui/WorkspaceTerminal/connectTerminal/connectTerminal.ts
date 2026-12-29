import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import type { MutableRefObject } from 'react'
import { stopNpmScriptRun } from '../../../lib/npmScriptRuns/npmScriptRuns'
import { clearTerminalActivity } from '../../../lib/terminalActivity/terminalActivity'
import {
  setPreviewTerminalOutput,
  visibleOutputLines,
} from '../../../lib/previewTerminalOutput/previewTerminalOutput'
import { estimateTerminalSize } from '../utils/estimateTerminalSize/estimateTerminalSize'
import { gatewayApiBase, gatewayScope } from '../../../../../utils/host/host/gatewayScope'
import { sentCommands } from '../utils/terminalCommands/terminalCommands'
import { terminalTheme } from '../utils/terminalTheme/terminalTheme'
import { terminalFileLinkProvider } from '../utils/terminalFileLinkProvider/terminalFileLinkProvider'
import { attachTerminalFit } from '../utils/terminalFit/terminalFit'
import {
  handleTerminalMessage,
  type TerminalSession,
} from '../utils/handleTerminalMessage/handleTerminalMessage'

export type TerminalOptions = {
  sessionKey: string
  command?: string
  script?: string
  preview?: boolean
  previewStart?: boolean
}

function reportPreviewStartFailure(props: {
  previewStart?: boolean
  workspaceId: string
  message: string
}): void {
  if (!props.previewStart) return
  window.dispatchEvent(
    new CustomEvent('workspace-preview-dev-result', {
      detail: {
        workspaceId: props.workspaceId,
        success: false,
        message: props.message,
      },
    }),
  )
}

function terminalSocketUrl(props: {
  options: TerminalOptions
  sessionId: string
  workspaceId: string
  terminal: Terminal
  attempt: number
}): string {
  const { options, sessionId, workspaceId, terminal, attempt } = props
  const resumeOnly = Boolean(options.script && !options.command && attempt === 0)
  // A command is an explicit run, so it also clears a termination recorded by
  // the Debug page for the panel it reuses (the preview terminal).
  const restart = attempt > 0 || Boolean(options.command)
  // A command that has not been sent yet starts in a new shell instead of
  // reattaching to one left over from an earlier run of the same panel.
  const fresh = Boolean(options.command) && !sentCommands.has(sessionId)
  const scope = gatewayScope()
  const prefix = scope ? gatewayApiBase(scope) : ''
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${prefix}/api/workspace/terminal?session=${encodeURIComponent(sessionId)}&workspace=${encodeURIComponent(workspaceId)}&cols=${terminal.cols}&rows=${terminal.rows}${resumeOnly ? '&resume=1' : ''}${options.preview ? '&preview=1' : ''}${options.script ? `&script=${encodeURIComponent(options.script)}` : ''}${restart ? '&restart=1' : ''}${fresh ? '&fresh=1' : ''}`
}

/** Shares the last visible lines with the preview panel. */
function publishTerminalOutput(props: { terminal: Terminal; workspaceId: string }): void {
  const buffer = props.terminal.buffer.active
  const end = buffer.baseY + buffer.cursorY
  const rows: string[] = []
  for (let index = Math.max(0, end - 40); index <= end; index += 1)
    rows.push(buffer.getLine(index)?.translateToString(true) ?? '')
  setPreviewTerminalOutput({
    workspaceId: props.workspaceId,
    lines: visibleOutputLines({ rows, limit: 12 }).lines,
  })
}

/** Creates the terminal in the element, sized to fit it or to the size it will be shown at. */
function openTerminal(props: { element: HTMLDivElement }) {
  const { element } = props
  const theme = () => terminalTheme(element)
  const terminal = new Terminal({
    cursorBlink: true,
    fontFamily: 'JetBrains Mono Variable, "JetBrains Mono Blocks", monospace',
    fontSize: 13,
    theme: theme(),
    scrollback: 10000,
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  terminal.open(element)
  if (element.clientWidth > 0 && element.clientHeight > 0) fit.fit()
  else {
    // Started in the background (a hidden tab): open the shell at the size it
    // will be shown at, not xterm's 80x24 default.
    const { size } = estimateTerminalSize({
      element: element,
      fontFamily: terminal.options.fontFamily ?? 'monospace',
      fontSize: terminal.options.fontSize ?? 13,
    })
    if (size) terminal.resize(size.cols, size.rows)
  }
  return { terminal, fit, theme }
}

/** Opens the terminal in the element and connects it to its shell session; returns the cleanup. */
export function connectTerminal(props: {
  element: HTMLDivElement
  options: TerminalOptions
  workspaceId: string
  sessionId: string
  attempt: number
  rootPath: () => string | undefined
  setError: TerminalSession['setError']
  setTerminated: (terminated: boolean) => void
  onProcessChange: MutableRefObject<((title: string | null) => void) | undefined>
}): () => void {
  const { element, options, workspaceId, sessionId, setError } = props
  const state = {
    disposed: false,
    reattached: false,
    awaitingReattachProcess: false,
    outputBuffer: '',
    ranProcess: false,
  }
  const { terminal, fit, theme } = openTerminal({ element })
  const linkProvider = terminal.registerLinkProvider(
    terminalFileLinkProvider({ terminal, rootPath: props.rootPath }),
  )
  const socket = new WebSocket(
    terminalSocketUrl({
      options,
      sessionId,
      workspaceId,
      terminal,
      attempt: props.attempt,
    }),
  )
  let lastCols = 0
  let lastRows = 0
  let commandTimer: ReturnType<typeof setTimeout> | undefined
  const publishPreviewOutput = () => {
    if (!state.disposed) publishTerminalOutput({ terminal, workspaceId })
  }
  const command = options.command?.trim()
  const scheduleCommand = () => {
    commandTimer = setTimeout(() => {
      commandTimer = undefined
      if (socket.readyState !== WebSocket.OPEN) return
      if (state.reattached || sentCommands.has(sessionId)) return
      sentCommands.add(sessionId)
      // The command is the run. A short one can end before the server ever
      // sees its process, and then only the idle shell is reported.
      if (options.script) state.ranProcess = true
      // Scripts leave the shell open when they finish, so the output and a
      // prompt stay available instead of the session ending.
      socket.send(JSON.stringify({ type: 'input', data: `${command}\r` }))
    }, 250)
  }
  const sendResize = () => {
    if (terminal.cols === lastCols && terminal.rows === lastRows) return
    if (socket.readyState !== WebSocket.OPEN) return
    lastCols = terminal.cols
    lastRows = terminal.rows
    socket.send(
      JSON.stringify({ type: 'resize', cols: terminal.cols, rows: terminal.rows }),
    )
  }
  const fitting = attachTerminalFit({
    element,
    fit,
    isDisposed: () => state.disposed,
    sendResize,
  })
  const themeObserver = new MutationObserver(() => {
    terminal.options.theme = theme()
  })
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style', 'data-theme'],
  })
  socket.addEventListener('open', () => {
    if (element.clientWidth === 0 || element.clientHeight === 0) return
    fit.fit()
    sendResize()
  })
  const fail = (text: string) => {
    setError(text)
    reportPreviewStartFailure({
      previewStart: options.previewStart,
      workspaceId,
      message: text,
    })
  }
  const session: TerminalSession = {
    props: options,
    workspaceId,
    sessionId,
    command,
    terminal,
    state,
    setError,
    setTerminated: props.setTerminated,
    onProcessChange: (title) => props.onProcessChange.current?.(title),
    fail,
    scheduleCommand,
    publishPreviewOutput,
  }
  socket.addEventListener('message', (event) => {
    if (state.disposed) return
    try {
      handleTerminalMessage({ session, message: JSON.parse(event.data) })
    } catch {
      setError('Received an invalid terminal response.')
    }
  })
  socket.addEventListener('error', () => {
    if (state.disposed) return
    fail('Unable to connect to the terminal.')
  })
  socket.addEventListener('close', () => {
    if (state.disposed) return
    clearTerminalActivity({ workspaceId, panelId: options.sessionKey })
    stopNpmScriptRun(options.sessionKey, workspaceId)
    const text = 'Terminal disconnected.'
    setError((current) => {
      const next = current || text
      if (!current)
        reportPreviewStartFailure({
          previewStart: options.previewStart,
          workspaceId,
          message: next,
        })
      return next
    })
  })
  const closeSession = (event: Event) => {
    if ((event as CustomEvent<string>).detail !== options.sessionKey) return
    sentCommands.delete(sessionId)
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ type: 'dispose' }))
  }
  window.addEventListener('workspace-terminal-close', closeSession)
  const input = terminal.onData((data) => {
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ type: 'input', data }))
  })
  return () => {
    state.disposed = true
    clearTerminalActivity({ workspaceId, panelId: options.sessionKey })
    window.removeEventListener('workspace-terminal-close', closeSession)
    fitting.dispose()
    themeObserver.disconnect()
    if (commandTimer) clearTimeout(commandTimer)
    linkProvider.dispose()
    input.dispose()
    socket.close()
    terminal.dispose()
  }
}
