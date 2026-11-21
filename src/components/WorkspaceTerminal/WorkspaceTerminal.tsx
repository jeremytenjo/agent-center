import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Button } from '../ui/button'

export function WorkspaceTerminal() {
  const element = useRef<HTMLDivElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!element.current) return
    let disposed = false
    setError('')
    const styles = getComputedStyle(element.current.parentElement!)
    const terminal = new Terminal({
      cursorBlink: true,
      fontFamily: 'JetBrains Mono, monospace',
      fontSize: 13,
      theme: { background: styles.backgroundColor, foreground: styles.color },
      scrollback: 10000,
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(element.current)
    const socket = new WebSocket(
      `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/workspace/terminal`,
    )
    const resize = () => {
      if (
        !element.current ||
        element.current.clientWidth === 0 ||
        element.current.clientHeight === 0
      )
        return
      fit.fit()
      if (socket.readyState === WebSocket.OPEN)
        socket.send(
          JSON.stringify({ type: 'resize', cols: terminal.cols, rows: terminal.rows }),
        )
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element.current)
    socket.addEventListener('open', resize)
    socket.addEventListener('message', (event) => {
      try {
        const message = JSON.parse(event.data)
        if (message.type === 'data') terminal.write(message.data)
        if (message.type === 'error') setError(message.message)
        if (message.type === 'exit')
          setError(`Shell exited with code ${message.exitCode}.`)
      } catch {
        setError('Received an invalid terminal response.')
      }
    })
    socket.addEventListener('error', () => {
      if (!disposed) setError('Unable to connect to the terminal.')
    })
    socket.addEventListener('close', () => {
      if (!disposed) setError((current) => current || 'Terminal disconnected.')
    })
    const input = terminal.onData((data) => {
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: 'input', data }))
    })
    return () => {
      disposed = true
      observer.disconnect()
      input.dispose()
      socket.close()
      terminal.dispose()
    }
  }, [attempt])
  return (
    <div className='flex size-full min-h-0 flex-col bg-background p-2'>
      {error ? (
        <div
          role='alert'
          className='flex items-center gap-2 text-sm text-muted-foreground'
        >
          <span>{error}</span>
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
