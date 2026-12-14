import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react'
import useSWR from 'swr'
import {
  AppWindowIcon,
  CircleAlertIcon,
  MonitorIcon,
  PlayIcon,
  RotateCwIcon,
  SquareIcon,
} from 'lucide-react'

import { apiGet, apiPost, apiUrl } from '../../utils/api'
import { cn } from '../../lib/utils'
import { visibleOutputLines } from '../../lib/previewTerminalOutput/previewTerminalOutput'
import { ProcessLogsCard } from '../ProcessLogsCard/ProcessLogsCard'
import { Alert, AlertDescription, AlertTitle } from '../ui/alert'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../ui/empty'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import type { ElectronAppView } from '../../core/repositories/electronApp/electronApp'
import type {
  ElectronPreviewFrame,
  ElectronPreviewInput,
  ElectronPreviewView,
} from '../../server/electronPreview/electronPreview'

export type ElectronPreviewState = { app: ElectronAppView; preview: ElectronPreviewView }
type Action = 'start' | 'stop' | 'restart' | 'show' | 'select-target'

/** DevTools Protocol modifier bits: Alt 1, Ctrl 2, Meta 4, Shift 8. */
export function modifierBits(event: {
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}): number {
  return (
    (event.altKey ? 1 : 0) |
    (event.ctrlKey ? 2 : 0) |
    (event.metaKey ? 4 : 0) |
    (event.shiftKey ? 8 : 0)
  )
}

/**
 * Maps a point in the panel to the app's CSS pixels. The frame is drawn with
 * object-contain, so it is scaled to fit and centered with letterboxing; a
 * point in the letterbox is outside the app and returns null.
 */
export function mirrorPoint(props: {
  clientX: number
  clientY: number
  rect: { left: number; top: number; width: number; height: number }
  frame: { width: number; height: number }
}): { x: number; y: number } | null {
  const { rect, frame } = props
  if (!frame.width || !frame.height || !rect.width || !rect.height) return null
  const scale = Math.min(rect.width / frame.width, rect.height / frame.height)
  const offsetX = (rect.width - frame.width * scale) / 2
  const offsetY = (rect.height - frame.height * scale) / 2
  const x = (props.clientX - rect.left - offsetX) / scale
  const y = (props.clientY - rect.top - offsetY) / scale
  if (x < 0 || y < 0 || x > frame.width || y > frame.height) return null
  return { x: Math.round(x), y: Math.round(y) }
}

/** Turns a key event into DevTools input: printable keys carry text, others are raw. */
export function keyInput(
  action: 'down' | 'up',
  event: {
    key: string
    code: string
    keyCode: number
    altKey: boolean
    ctrlKey: boolean
    metaKey: boolean
    shiftKey: boolean
  },
): ElectronPreviewInput {
  const modifiers = modifierBits(event)
  const printable = event.key.length === 1 && !event.ctrlKey && !event.metaKey
  if (action === 'up')
    return {
      type: 'key',
      action: 'keyUp',
      key: event.key,
      code: event.code,
      keyCode: event.keyCode,
      modifiers,
    }
  if (printable)
    return {
      type: 'key',
      action: 'keyDown',
      key: event.key,
      code: event.code,
      text: event.key,
      keyCode: event.keyCode,
      modifiers,
    }
  return {
    type: 'key',
    action: 'rawKeyDown',
    key: event.key,
    code: event.code,
    keyCode: event.keyCode,
    ...(event.key === 'Enter' ? { text: '\r' } : {}),
    modifiers,
  }
}

const statusLabel: Record<ElectronPreviewView['status'], string> = {
  stopped: 'Stopped',
  starting: 'Starting',
  running: 'Running',
  error: 'Error',
}
const statusVariant: Record<
  ElectronPreviewView['status'],
  'outline' | 'info' | 'success' | 'destructive'
> = {
  stopped: 'outline',
  starting: 'info',
  running: 'success',
  error: 'destructive',
}

/**
 * The Electron Preview panel: a live mirror of the workspace's Electron app,
 * which runs as its own process with its own user data folder.
 */
export function ElectronPreviewPanel(props: { workspaceId: string }) {
  const path = `/api/electron-preview?workspaceId=${encodeURIComponent(props.workspaceId)}`
  const { data, error, mutate } = useSWR<ElectronPreviewState>(path, (key: string) =>
    apiGet<ElectronPreviewState>({ path: key }),
  )
  const [preview, setPreview] = useState<ElectronPreviewView | null>(null)
  const [pending, setPending] = useState<Action | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const image = useRef<HTMLImageElement>(null)
  const frame = useRef<ElectronPreviewFrame | null>(null)
  const [hasFrame, setHasFrame] = useState(false)

  useEffect(() => {
    setPreview(null)
    frame.current = null
    setHasFrame(false)
    const source = new EventSource(
      apiUrl(
        `/api/electron-preview/stream?workspaceId=${encodeURIComponent(props.workspaceId)}`,
      ),
    )
    source.addEventListener('status', (event) => {
      const next = JSON.parse((event as MessageEvent).data) as {
        preview: ElectronPreviewView
      }
      setPreview(next.preview)
      if (next.preview.status !== 'running') {
        frame.current = null
        setHasFrame(false)
      }
    })
    source.addEventListener('frame', (event) => {
      const next = JSON.parse((event as MessageEvent).data) as {
        frame: ElectronPreviewFrame
      }
      frame.current = next.frame
      // Frames bypass React state so a busy app does not re-render the panel.
      if (image.current) image.current.src = `data:image/jpeg;base64,${next.frame.data}`
      setHasFrame(true)
    })
    return () => source.close()
  }, [props.workspaceId])

  const run = async (action: Action, targetId?: string): Promise<void> => {
    setPending(action)
    setActionError(null)
    try {
      const result = await apiPost<{ preview: ElectronPreviewView }>({
        path: '/api/electron-preview',
        body: {
          workspaceId: props.workspaceId,
          action,
          ...(targetId ? { targetId } : {}),
        },
      })
      setPreview(result.preview)
      void mutate()
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPending(null)
    }
  }

  const send = (event: ElectronPreviewInput): void => {
    void apiPost({
      path: '/api/electron-preview/input',
      body: { workspaceId: props.workspaceId, event },
    }).catch(() => undefined)
  }
  const moveQueued = useRef<{
    x: number
    y: number
    buttons: number
    modifiers: number
  } | null>(null)
  const point = (event: { clientX: number; clientY: number }) => {
    const current = frame.current
    const element = image.current
    if (!current || !element) return null
    return mirrorPoint({
      clientX: event.clientX,
      clientY: event.clientY,
      rect: element.getBoundingClientRect(),
      frame: current,
    })
  }
  const button = (value: number): 'left' | 'middle' | 'right' =>
    value === 1 ? 'middle' : value === 2 ? 'right' : 'left'
  const onPointer =
    (action: 'mousePressed' | 'mouseReleased') => (event: PointerEvent) => {
      const at = point(event)
      if (!at) return
      event.preventDefault()
      if (action === 'mousePressed') event.currentTarget.parentElement?.focus()
      send({
        type: 'mouse',
        action,
        ...at,
        button: button(event.button),
        clickCount: Math.max(1, event.detail || 1),
        modifiers: modifierBits(event),
      })
    }
  const onPointerMove = (event: PointerEvent) => {
    const at = point(event)
    if (!at) return
    const queued = moveQueued.current
    moveQueued.current = { ...at, buttons: event.buttons, modifiers: modifierBits(event) }
    if (queued) return
    requestAnimationFrame(() => {
      const move = moveQueued.current
      moveQueued.current = null
      if (!move) return
      send({
        type: 'mouse',
        action: 'mouseMoved',
        x: move.x,
        y: move.y,
        button: move.buttons & 1 ? 'left' : 'none',
        modifiers: move.modifiers,
      })
    })
  }
  const onWheel = (event: WheelEvent) => {
    const at = point(event)
    if (!at) return
    send({
      type: 'mouse',
      action: 'mouseWheel',
      ...at,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      modifiers: modifierBits(event),
    })
  }
  const onKey = (action: 'down' | 'up') => (event: KeyboardEvent) => {
    if (!hasFrame) return
    event.preventDefault()
    event.stopPropagation()
    send(keyInput(action, event))
  }

  if (error)
    return (
      <ElectronPreviewMessage
        title='Could not load the Electron preview'
        body={error instanceof Error ? error.message : String(error)}
      />
    )
  if (!data) return <div className='p-6 text-sm text-muted-foreground'>Loading…</div>

  return (
    <ElectronPreviewView
      state={{ app: data.app, preview: preview ?? data.preview }}
      pending={pending}
      actionError={actionError}
      hasFrame={hasFrame}
      onAction={(action, targetId) => void run(action, targetId)}
      mirror={
        <div
          tabIndex={0}
          aria-label='Electron app preview. Click to interact; keys go to the app while focused.'
          className='relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black outline-none focus-visible:ring-2 focus-visible:ring-ring'
          onKeyDown={onKey('down')}
          onKeyUp={onKey('up')}
          onContextMenu={(event) => event.preventDefault()}
        >
          <img
            ref={image}
            alt=''
            draggable={false}
            // Absolute so the frame's own size never stretches the dock layout.
            className={cn(
              'absolute inset-0 size-full object-contain select-none',
              !hasFrame && 'invisible',
            )}
            onPointerDown={onPointer('mousePressed')}
            onPointerUp={onPointer('mouseReleased')}
            onPointerMove={onPointerMove}
            onWheel={onWheel}
          />
        </div>
      }
    />
  )
}

function ElectronPreviewMessage(props: {
  title: string
  body?: string
  action?: React.ReactNode
}) {
  return (
    <Empty className='h-full'>
      <EmptyHeader>
        <EmptyMedia variant='icon'>
          <MonitorIcon />
        </EmptyMedia>
        <EmptyTitle>{props.title}</EmptyTitle>
        {props.body ? (
          <EmptyDescription className='text-pretty'>{props.body}</EmptyDescription>
        ) : null}
      </EmptyHeader>
      {props.action ? <EmptyContent>{props.action}</EmptyContent> : null}
    </Empty>
  )
}

/** The panel's layout for a given state; the mirror element is passed in. */
export function ElectronPreviewView(props: {
  state: ElectronPreviewState
  pending: Action | null
  actionError: string | null
  hasFrame: boolean
  onAction: (action: Action, targetId?: string) => void
  mirror: React.ReactNode
}) {
  const { app, preview } = props.state
  if (!app.electron)
    return (
      <ElectronPreviewMessage
        title='Not an Electron app'
        body='This workspace’s package.json does not depend on electron.'
      />
    )
  if (!app.launch)
    return (
      <ElectronPreviewMessage
        title='Agent Center cannot start this app'
        body={app.message ?? undefined}
      />
    )
  const live = preview.status === 'running' || preview.status === 'starting'
  const busy = props.pending !== null
  return (
    <div className='flex h-full min-h-0 flex-col'>
      <div className='flex shrink-0 items-center gap-2 border-b border-border px-3 py-2'>
        <span className='truncate text-sm font-medium'>{app.name}</span>
        <Badge variant={statusVariant[preview.status]}>
          {statusLabel[preview.status]}
        </Badge>
        {preview.targets.length > 1 ? (
          <Select
            value={preview.targetId ?? undefined}
            onValueChange={(value) => props.onAction('select-target', value)}
          >
            <SelectTrigger size='sm' className='max-w-56' aria-label='Window'>
              <SelectValue placeholder='Window' />
            </SelectTrigger>
            <SelectContent>
              {preview.targets.map((target) => (
                <SelectItem key={target.id} value={target.id}>
                  {target.title || target.url || 'Window'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <div className='ml-auto flex items-center gap-1.5'>
          {live ? (
            <>
              <Button
                variant='ghost'
                size='sm'
                disabled={busy || preview.status !== 'running'}
                onClick={() => props.onAction('show')}
                title='Bring up the real window for native menus and dialogs'
              >
                <AppWindowIcon data-icon='inline-start' />
                Show Window
              </Button>
              <Button
                variant='ghost'
                size='sm'
                disabled={busy}
                onClick={() => props.onAction('restart')}
              >
                <RotateCwIcon data-icon='inline-start' />
                Restart
              </Button>
              <Button
                variant='outline'
                size='sm'
                disabled={busy}
                onClick={() => props.onAction('stop')}
              >
                <SquareIcon data-icon='inline-start' />
                Stop
              </Button>
            </>
          ) : preview.status === 'error' ? (
            <Button size='sm' disabled={busy} onClick={() => props.onAction('restart')}>
              <RotateCwIcon data-icon='inline-start' />
              Restart
            </Button>
          ) : null}
        </div>
      </div>
      {props.actionError ? (
        <Alert variant='destructive' className='m-3 w-auto'>
          <CircleAlertIcon />
          <AlertTitle>Could not do that</AlertTitle>
          <AlertDescription>{props.actionError}</AlertDescription>
        </Alert>
      ) : null}
      {preview.status === 'stopped' ? (
        <ElectronPreviewMessage
          title='Electron preview'
          body={`Run ${app.name} from this workspace with its own data folder and use it here.`}
          action={
            <Button disabled={busy} onClick={() => props.onAction('start')}>
              <PlayIcon data-icon='inline-start' />
              Start
            </Button>
          }
        />
      ) : preview.status === 'error' ? (
        <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3'>
          <Alert variant='destructive'>
            <CircleAlertIcon />
            <AlertTitle>The preview stopped</AlertTitle>
            <AlertDescription>{preview.message}</AlertDescription>
          </Alert>
          <ProcessLogsCard
            label='App output'
            steps={[]}
            output={
              visibleOutputLines({ rows: preview.log.split('\n'), limit: 40 }).lines
            }
          />
        </div>
      ) : (
        <div className='relative flex min-h-0 flex-1 flex-col'>
          {props.mirror}
          {!props.hasFrame ? (
            <div className='absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center'>
              <p className='text-sm text-muted-foreground'>
                {preview.message ?? 'Starting…'}
              </p>
              <ProcessLogsCard
                label='App output'
                steps={[]}
                output={
                  visibleOutputLines({ rows: preview.log.split('\n'), limit: 12 }).lines
                }
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
