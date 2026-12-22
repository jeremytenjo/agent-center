import { NativePreview } from './NativePreview'
import { useEffect, useRef, useState } from 'react'
import {
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelProps,
} from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import { ArrowUpRightIcon, PlusIcon, RefreshCwIcon } from 'lucide-react'

import { apiGet, apiPost } from '@agent-center/utils/api/api/api'
import { useDockviewTabNavigation } from '@agent-center/utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { Button } from '@agent-center/components/ui/button'
import { ProcessLogsCard } from '../ProcessLogsCard/ProcessLogsCard'
import { visibleOutputLines } from '../../lib/previewTerminalOutput/previewTerminalOutput'
import { Input } from '@agent-center/components/ui/input'
import { desktopBridge } from '@agent-center/utils/host/host/host'

export type PreviewTarget = {
  kind: 'feature' | 'conversation'
  id: string
  agentId?: string
  name: string
}

type Status = {
  port?: number
  state: 'starting' | 'running' | 'stopped' | 'failed' | 'missing'
  error?: string
}

function pathFor(props: { target: PreviewTarget }): string {
  const suffix = props.target.agentId
    ? `/${encodeURIComponent(props.target.agentId)}`
    : ''
  return `/api/previews/${props.target.kind}/${encodeURIComponent(props.target.id)}${suffix}`
}

export function PreviewPanel(
  props: IDockviewPanelProps<{ target: PreviewTarget; route?: string }>,
) {
  const target = props.params.target
  const [status, setStatus] = useState<Status>({ state: 'starting' })
  const [route, setRoute] = useState(props.params.route ?? '/')
  const [activeRoute, setActiveRoute] = useState(props.params.route ?? '/')
  const [version, setVersion] = useState(0)
  const path = pathFor({ target })

  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async (): Promise<void> => {
      try {
        const result = await apiGet<Status>({ path })
        if (disposed) return
        if (result.state === 'missing') {
          props.api.close()
          return
        }
        setStatus(result)
        if (
          result.state === 'starting' ||
          result.state === 'running' ||
          result.state === 'stopped'
        )
          timer = setTimeout(() => void poll(), 2000)
      } catch (error) {
        if (!disposed) setStatus({ state: 'failed', error: String(error) })
      }
    }
    void (async () => {
      try {
        const existing = await apiGet<Status>({ path })
        if (disposed) return
        if (existing.state === 'missing' || version > 0) await apiPost({ path, body: {} })
        await poll()
      } catch (error) {
        if (!disposed) setStatus({ state: 'failed', error: String(error) })
      }
    })()
    return () => {
      disposed = true
      if (timer) clearTimeout(timer)
    }
  }, [path, version])

  const origin = `http://127.0.0.1:${status.port}`
  const url = `${origin}${activeRoute}`
  return (
    <div className='flex h-full min-h-0 flex-col bg-background text-foreground'>
      <form
        className='flex items-center gap-2 border-b p-2'
        onSubmit={(event) => {
          event.preventDefault()
          const next = route.startsWith('/') && !route.startsWith('//') ? route : '/'
          setActiveRoute(next)
          props.api.updateParameters({ target, route: next })
        }}
      >
        <Input
          aria-label='Preview route'
          value={route}
          onChange={(event) => setRoute(event.target.value)}
          className='h-8 min-w-0 flex-1'
        />
        <Button type='submit' size='sm' variant='outline'>
          Go
        </Button>
        <Button
          type='button'
          size='icon-sm'
          variant='outline'
          aria-label='Refresh preview'
          onClick={() => setVersion((value) => value + 1)}
        >
          <RefreshCwIcon />
        </Button>
        {status.state === 'running' ? (
          <Button asChild size='icon-sm' variant='outline'>
            <a
              href={url}
              target='_blank'
              rel='noreferrer'
              aria-label='Open preview in new tab'
            >
              <ArrowUpRightIcon />
            </a>
          </Button>
        ) : null}
      </form>
      {status.state === 'running' ? (
        desktopBridge() ? (
          <NativePreview key={url + ':' + version} id={props.api.id} url={url} />
        ) : (
          <iframe
            key={`${url}:${version}`}
            title={`${target.name} preview`}
            src={url}
            className='min-h-0 w-full flex-1 border-0 bg-background'
          />
        )
      ) : (
        <div className='flex flex-1 flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground'>
          {status.state === 'starting'
            ? 'Starting preview…'
            : status.state === 'stopped'
              ? 'Preview server stopped.'
              : status.state === 'missing'
                ? 'Preview is no longer available.'
                : 'Preview could not start.'}
          {status.error ? (
            <ProcessLogsCard
              label='Preview error'
              steps={[
                {
                  id: 'error',
                  text: status.error.trim().split('\n')[0] ?? status.error,
                  state: 'failed',
                },
              ]}
              output={
                visibleOutputLines({
                  rows: status.error.trim().split('\n').slice(1),
                  limit: 12,
                }).lines
              }
            />
          ) : null}
          {status.state === 'failed' || status.state === 'stopped' ? (
            <Button size='sm' onClick={() => setVersion((value) => value + 1)}>
              {status.state === 'stopped' ? 'Start preview' : 'Retry'}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
}

const components = { preview: PreviewPanel }

export function PreviewWorkspace(props: {
  target: PreviewTarget | null
  request: number
}) {
  const api = useRef<DockviewApi | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const lastRequest = useRef(0)
  const [ready, setReady] = useState(false)
  useDockviewTabNavigation({ api, container })
  const add = (): void => {
    if (!api.current || !props.target) return
    api.current.addPanel({
      id: crypto.randomUUID(),
      component: 'preview',
      title: props.target.name,
      params: { target: props.target },
    })
  }
  useEffect(() => {
    if (!ready || !props.target || props.request === lastRequest.current) return
    lastRequest.current = props.request
    add()
  }, [ready, props.request, props.target])
  return (
    <div className='flex h-[calc(100vh-8rem)] min-h-[30rem] flex-col gap-2'>
      <div className='flex items-center justify-between'>
        <h1 className='text-sm font-medium'>Agent previews</h1>
        <Button size='sm' variant='outline' disabled={!props.target} onClick={add}>
          <PlusIcon />
          New tab
        </Button>
      </div>
      <div ref={container} className='min-h-0 flex-1'>
        <DockviewReact
          theme={themeDark}
          components={components}
          onReady={(event: DockviewReadyEvent) => {
            api.current = event.api
            void (async () => {
              try {
                const saved = await desktopBridge()?.loadLayout()
                if (saved)
                  event.api.fromJSON(saved as Parameters<DockviewApi['fromJSON']>[0])
              } catch {
                /* Ignore an invalid saved layout. */
              }
              event.api.onDidLayoutChange(() => {
                void desktopBridge()
                  ?.saveLayout(event.api.toJSON())
                  .catch(() => undefined)
              })
              setReady(true)
            })()
          }}
        />
      </div>
    </div>
  )
}
