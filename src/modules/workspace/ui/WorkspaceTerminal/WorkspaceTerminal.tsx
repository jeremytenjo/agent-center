import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Badge } from '@agent-center/components/ui/Ui'
import { Button } from '@agent-center/components/ui/button'
import {
  startNpmScriptRun,
  stopNpmScriptRun,
} from '../../lib/npmScriptRuns/npmScriptRuns'
import {
  clearTerminalActivity,
  setTerminalActivity,
} from '../../lib/terminalActivity/terminalActivity'
import {
  resetPreviewTerminalOutput,
  setPreviewTerminalOutput,
  visibleOutputLines,
} from '../../lib/previewTerminalOutput/previewTerminalOutput'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import { useWorkspaces } from '../../lib/workspaceServers/workspaceServers'
import {
  terminalFailureMessage,
  terminalTerminatedMessage,
} from '../../core/terminalFailureMessage/terminalFailureMessage'
import { estimateTerminalSize } from './utils/estimateTerminalSize/estimateTerminalSize'
import { findTerminalFileLinks } from './terminalFileLinks/terminalFileLinks'
import { gatewayApiBase, gatewayScope } from '@agent-center/utils/host/host/gatewayScope'

import { sentCommands } from './utils/terminalCommands/terminalCommands'
import { renderTerminalText } from './utils/renderTerminalText/renderTerminalText'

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

export function WorkspaceTerminal(props: {
  sessionKey: string
  command?: string
  script?: string
  preview?: boolean
  previewStart?: boolean
  onProcessChange?: (title: string | null) => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const workspaceId = useActiveWorkspaceId()
  const { data: workspacesData } = useWorkspaces()
  const workspaceRootRef = useRef<string | undefined>(undefined)
  workspaceRootRef.current = workspacesData?.workspaces.find((workspace) =>
    workspaceId === 'main' ? workspace.main : workspace.id === workspaceId,
  )?.path
  const sessionId = `${props.sessionKey}@${workspaceId}`
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [terminated, setTerminated] = useState(false)
  const [measured, setMeasured] = useState(Boolean(props.command || props.script))
  const onProcessChange = useRef(props.onProcessChange)
  onProcessChange.current = props.onProcessChange
  useEffect(() => {
    if (!element.current || measured) return
    const check = () => {
      if (
        element.current &&
        element.current.clientWidth > 0 &&
        element.current.clientHeight > 0
      )
        setMeasured(true)
    }
    const observer = new ResizeObserver(check)
    observer.observe(element.current)
    check()
    return () => observer.disconnect()
  }, [measured])
  useEffect(() => {
    if (!element.current || !measured) return
    let disposed = false
    setError('')
    setTerminated(false)
    const theme = () => {
      const styles = getComputedStyle(element.current!)
      const color = (name: string) => styles.getPropertyValue(name).trim()
      return {
        background: color('--background'),
        foreground: color('--foreground'),
        cursor: color('--foreground'),
        cursorAccent: color('--background'),
        selectionBackground: color('--accent'),
        black: color('--muted-foreground'),
        red: color('--destructive'),
        green: color('--success'),
        yellow: color('--warning'),
        blue: color('--chart-1'),
        magenta: color('--chart-4'),
        cyan: color('--chart-1'),
        white: color('--foreground'),
        brightBlack: color('--muted-foreground'),
        brightRed: color('--destructive'),
        brightGreen: color('--success'),
        brightYellow: color('--warning'),
        brightBlue: color('--chart-1'),
        brightMagenta: color('--chart-4'),
        brightCyan: color('--chart-1'),
        brightWhite: color('--foreground'),
      }
    }
    const terminal = new Terminal({
      cursorBlink: true,
      fontFamily: 'JetBrains Mono Variable, "JetBrains Mono Blocks", monospace',
      fontSize: 13,
      theme: theme(),
      scrollback: 10000,
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    const linkProvider = terminal.registerLinkProvider({
      provideLinks(bufferLineNumber, callback) {
        const line = terminal.buffer.active.getLine(bufferLineNumber - 1)
        if (!line) {
          callback(undefined)
          return
        }
        const lineText = line.translateToString(true)
        const matches = findTerminalFileLinks({
          lineText,
          rootPath: workspaceRootRef.current,
        })
        if (matches.length === 0) {
          callback(undefined)
          return
        }
        callback(
          matches.map((match) => ({
            range: {
              start: { x: match.startX, y: bufferLineNumber },
              end: { x: match.endX, y: bufferLineNumber },
            },
            text: match.raw,
            decorations: { pointerCursor: true, underline: true },
            activate(event) {
              if (!event.altKey && !event.metaKey && !event.ctrlKey) return
              window.dispatchEvent(
                new CustomEvent('workspace-open-file', {
                  detail: {
                    path: match.path,
                    ...(match.line !== undefined ? { line: match.line } : {}),
                    ...(match.column !== undefined ? { column: match.column } : {}),
                  },
                }),
              )
              window.dispatchEvent(
                new CustomEvent('workspace-show-panel', { detail: 'main' }),
              )
            },
          })),
        )
      },
    })
    terminal.open(element.current)
    if (element.current.clientWidth > 0 && element.current.clientHeight > 0) fit.fit()
    else {
      // Started in the background (a hidden tab): open the shell at the size it
      // will be shown at, not xterm's 80x24 default.
      const { size } = estimateTerminalSize({
        element: element.current,
        fontFamily: terminal.options.fontFamily ?? 'monospace',
        fontSize: terminal.options.fontSize ?? 13,
      })
      if (size) terminal.resize(size.cols, size.rows)
    }
    const resumeOnly = Boolean(props.script && !props.command && attempt === 0)
    // A command is an explicit run, so it also clears a termination recorded by
    // the Debug page for the panel it reuses (the preview terminal).
    const restart = attempt > 0 || Boolean(props.command)
    // A command that has not been sent yet starts in a new shell instead of
    // reattaching to one left over from an earlier run of the same panel.
    const fresh = Boolean(props.command) && !sentCommands.has(sessionId)
    const scope = gatewayScope()
    const prefix = scope ? gatewayApiBase(scope) : ''
    const socket = new WebSocket(
      `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${prefix}/api/workspace/terminal?session=${encodeURIComponent(sessionId)}&workspace=${encodeURIComponent(workspaceId)}&cols=${terminal.cols}&rows=${terminal.rows}${resumeOnly ? '&resume=1' : ''}${props.preview ? '&preview=1' : ''}${props.script ? `&script=${encodeURIComponent(props.script)}` : ''}${restart ? '&restart=1' : ''}${fresh ? '&fresh=1' : ''}`,
    )
    let lastCols = 0
    let lastRows = 0
    let resizeTimer: ReturnType<typeof setTimeout> | undefined
    let commandTimer: ReturnType<typeof setTimeout> | undefined
    let reattached = false
    let outputBuffer = ''
    let ranProcess = false
    const publishPreviewOutput = () => {
      if (disposed) return
      const buffer = terminal.buffer.active
      const end = buffer.baseY + buffer.cursorY
      const rows: string[] = []
      for (let index = Math.max(0, end - 40); index <= end; index += 1)
        rows.push(buffer.getLine(index)?.translateToString(true) ?? '')
      setPreviewTerminalOutput({
        workspaceId,
        lines: visibleOutputLines({ rows, limit: 12 }).lines,
      })
    }
    const command = props.command?.trim()
    const scheduleCommand = () => {
      commandTimer = setTimeout(() => {
        commandTimer = undefined
        if (socket.readyState !== WebSocket.OPEN) return
        if (reattached || sentCommands.has(sessionId)) return
        sentCommands.add(sessionId)
        // The command is the run. A short one can end before the server ever
        // sees its process, and then only the idle shell is reported.
        if (props.script) ranProcess = true
        // Scripts leave the shell open when they finish, so the output and a
        // prompt stay available instead of the session ending.
        socket.send(JSON.stringify({ type: 'input', data: `${command}\r` }))
      }, 250)
    }
    const sendResize = () => {
      resizeTimer = undefined
      if (terminal.cols === lastCols && terminal.rows === lastRows) return
      if (socket.readyState !== WebSocket.OPEN) return
      lastCols = terminal.cols
      lastRows = terminal.rows
      socket.send(
        JSON.stringify({ type: 'resize', cols: terminal.cols, rows: terminal.rows }),
      )
    }
    const scheduleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(sendResize, 120)
    }
    const resize = () => {
      if (
        !element.current ||
        element.current.clientWidth === 0 ||
        element.current.clientHeight === 0
      )
        return
      fit.fit()
      scheduleResize()
    }
    // Dockview can reveal a terminal panel without changing the xterm element's
    // size. Refit on the next few frames so rows always fill the panel after
    // tabs, splitters, or the window settle.
    let burstFrame = 0
    const fitBurst = () => {
      if (disposed) return
      let remaining = 8
      const tick = () => {
        burstFrame = 0
        if (disposed) return
        resize()
        remaining -= 1
        if (remaining > 0) burstFrame = requestAnimationFrame(tick)
      }
      burstFrame = requestAnimationFrame(tick)
    }
    const refit = () => {
      if (disposed) return
      if (!burstFrame) fitBurst()
    }
    window.addEventListener('workspace-show-panel', refit)
    window.addEventListener('workspace-preview-update', refit)
    window.addEventListener('resize', refit)
    const initialRefit = window.setTimeout(refit, 250)
    const themeObserver = new MutationObserver(() => {
      terminal.options.theme = theme()
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme'],
    })
    const observer = new ResizeObserver(resize)
    observer.observe(element.current)
    if (element.current.parentElement) observer.observe(element.current.parentElement)
    void document.fonts.ready.then(() => {
      if (!disposed) resize()
    })
    socket.addEventListener('open', () => {
      if (
        !element.current ||
        element.current.clientWidth === 0 ||
        element.current.clientHeight === 0
      ) {
        return
      }
      fit.fit()
      sendResize()
    })
    socket.addEventListener('message', (event) => {
      if (disposed) return
      try {
        const message = JSON.parse(event.data)
        if (message.type === 'session') {
          reattached = message.reattached === true
          // The server replays a reattached session's history next, so the
          // preview output always starts from this session's own output.
          if (props.preview) resetPreviewTerminalOutput({ workspaceId })
          if (!reattached && command && !sentCommands.has(sessionId)) scheduleCommand()
        }
        if (message.type === 'session' && message.reattached && props.script) {
          // Assume the reattached script still runs; the process state the
          // server sends next clears it when the shell is idle at its prompt.
          ranProcess = true
          startNpmScriptRun({
            script: props.script,
            panelId: props.sessionKey,
            workspaceId,
            startedAt: Date.now(),
          })
        }
        if (message.type === 'data') {
          terminal.write(message.data, props.preview ? publishPreviewOutput : undefined)
          outputBuffer = (outputBuffer + message.data).slice(-50_000)
        }
        if (
          message.type === 'process' &&
          (typeof message.title === 'string' || message.title === null)
        ) {
          // A script stopped at the prompt (Ctrl-C) leaves the shell open, so
          // no exit arrives. Its foreground process ending is the end of the run.
          if (typeof message.title === 'string') ranProcess = true
          else if (ranProcess && props.script)
            stopNpmScriptRun(props.sessionKey, workspaceId)
          onProcessChange.current?.(message.title)
          setTerminalActivity({
            workspaceId,
            panelId: props.sessionKey,
            title: message.title,
            longRunning: message.longRunning === true,
          })
        }
        if (message.type === 'error') {
          const text =
            typeof message.message === 'string'
              ? message.message
              : 'The dev command failed to start.'
          setError(text)
          reportPreviewStartFailure({
            previewStart: props.previewStart,
            workspaceId,
            message: text,
          })
        }
        if (message.type === 'terminated') {
          setTerminated(true)
          sentCommands.delete(sessionId)
          onProcessChange.current?.(null)
          clearTerminalActivity({ workspaceId, panelId: props.sessionKey })
          stopNpmScriptRun(props.sessionKey, workspaceId)
          const text = terminalTerminatedMessage({
            at:
              typeof message.terminatedAt === 'string' ? message.terminatedAt : undefined,
          })
          setError(text)
          reportPreviewStartFailure({
            previewStart: props.previewStart,
            workspaceId,
            message: text,
          })
        }
        if (message.type === 'exit') {
          if (disposed) return
          sentCommands.delete(sessionId)
          onProcessChange.current?.(null)
          clearTerminalActivity({ workspaceId, panelId: props.sessionKey })
          stopNpmScriptRun(props.sessionKey, workspaceId)
          const output =
            typeof message.output === 'string' && message.output
              ? message.output
              : outputBuffer
          const exitCode =
            typeof message.exitCode === 'number' ? message.exitCode : undefined
          if (message.terminated === true) setTerminated(true)
          // Replay the output through a terminal so redraws read as they looked.
          const shown =
            message.terminated === true
              ? Promise.resolve(terminalTerminatedMessage({}))
              : renderTerminalText({ output, cols: terminal.cols })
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
            if (disposed) return
            setError(text)
            reportPreviewStartFailure({
              previewStart: props.previewStart,
              workspaceId,
              message: text,
            })
          })
        }
      } catch {
        setError('Received an invalid terminal response.')
      }
    })
    socket.addEventListener('error', () => {
      if (disposed) return
      const text = 'Unable to connect to the terminal.'
      setError(text)
      reportPreviewStartFailure({
        previewStart: props.previewStart,
        workspaceId,
        message: text,
      })
    })
    socket.addEventListener('close', () => {
      if (disposed) return
      clearTerminalActivity({ workspaceId, panelId: props.sessionKey })
      stopNpmScriptRun(props.sessionKey, workspaceId)
      const text = 'Terminal disconnected.'
      setError((current) => {
        const next = current || text
        if (!current)
          reportPreviewStartFailure({
            previewStart: props.previewStart,
            workspaceId,
            message: next,
          })
        return next
      })
    })
    const closeSession = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== props.sessionKey) return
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
      disposed = true
      clearTerminalActivity({ workspaceId, panelId: props.sessionKey })
      window.removeEventListener('workspace-terminal-close', closeSession)
      window.removeEventListener('workspace-show-panel', refit)
      window.removeEventListener('workspace-preview-update', refit)
      window.removeEventListener('resize', refit)
      window.clearTimeout(initialRefit)
      if (burstFrame) cancelAnimationFrame(burstFrame)
      observer.disconnect()
      themeObserver.disconnect()
      if (resizeTimer) clearTimeout(resizeTimer)
      if (commandTimer) clearTimeout(commandTimer)
      linkProvider.dispose()
      input.dispose()
      socket.close()
      terminal.dispose()
    }
  }, [
    attempt,
    measured,
    props.command,
    props.preview,
    props.previewStart,
    props.script,
    props.sessionKey,
    sessionId,
    workspaceId,
  ])
  return (
    <div className='absolute inset-0 flex min-h-0 flex-col bg-background p-2'>
      {error ? (
        <div
          role='alert'
          className='flex flex-wrap items-center gap-2 text-sm text-muted-foreground'
        >
          {terminated ? <Badge tone='bad'>Terminated</Badge> : null}
          <span className='max-h-60 min-w-0 basis-full overflow-auto font-mono text-xs whitespace-pre-wrap text-pretty'>
            {error}
          </span>
          <Button
            variant='outline'
            size='sm'
            onClick={() => setAttempt((value) => value + 1)}
          >
            Restart terminal
          </Button>
        </div>
      ) : null}
      <div
        ref={element}
        aria-label='Workspace terminal'
        className='min-h-0 min-w-0 flex-1 overflow-hidden'
      />
    </div>
  )
}
