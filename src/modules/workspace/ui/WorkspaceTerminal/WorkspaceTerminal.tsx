import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import { useWorkspaces } from '../../lib/workspaceServers/workspaceServers'
import { connectTerminal } from './connectTerminal/connectTerminal'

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
    setError('')
    setTerminated(false)
    return connectTerminal({
      element: element.current,
      options: {
        sessionKey: props.sessionKey,
        command: props.command,
        script: props.script,
        preview: props.preview,
        previewStart: props.previewStart,
      },
      workspaceId,
      sessionId,
      attempt,
      rootPath: () => workspaceRootRef.current,
      setError,
      setTerminated,
      onProcessChange,
    })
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
        <ErrorMessage
          size='sm'
          title={terminated ? 'Terminated' : undefined}
          className='mb-2'
          actions={
            <Button
              variant='outline'
              size='sm'
              onClick={() => setAttempt((value) => value + 1)}
            >
              Restart terminal
            </Button>
          }
        >
          <span className='block max-h-60 overflow-auto font-mono text-xs whitespace-pre-wrap'>
            {error}
          </span>
        </ErrorMessage>
      ) : null}
      <div
        ref={element}
        aria-label='Workspace terminal'
        className='min-h-0 min-w-0 flex-1 overflow-hidden'
      />
    </div>
  )
}
