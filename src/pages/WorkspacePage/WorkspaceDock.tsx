import { createContext, useContext, useEffect, useRef, useState } from 'react'
import {
  DockviewDefaultTab,
  DockviewReact,
  themeDark,
  type BuiltInContextMenuItem,
  type ReactContextMenuItemConfig,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanel,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import { PinIcon, PlusIcon } from 'lucide-react'

import { NativePreview } from '../../components/PreviewWorkspace/NativePreview'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { readWorkspaceLayout } from './utils/workspaceLayout'
import { WebsiteToolbar } from './WebsiteToolbar'
import { websiteAddress } from './utils/websiteAddress'

type WebsiteParams = {
  url: string
  project?: boolean
  favicon?: string
  pinned?: boolean
}
type DockviewLayout = Parameters<DockviewApi['fromJSON']>[0]

function WebsiteTab(props: IDockviewPanelHeaderProps<WebsiteParams>) {
  const pinned = props.params.pinned === true
  const [favicon, setFavicon] = useState(props.params.favicon)
  useEffect(() => {
    setFavicon(props.params.favicon)
    const subscription = props.api.onDidParametersChange((params) =>
      setFavicon((params as WebsiteParams).favicon),
    )
    return () => subscription.dispose()
  }, [props.api, props.params.favicon])
  return (
    <div className='flex h-full max-w-72 items-center gap-2 [&_.dv-default-tab]:min-w-0 [&_.dv-default-tab-action]:shrink-0 [&_.dv-default-tab-content]:min-w-0 [&_.dv-default-tab-content]:truncate'>
      {pinned ? (
        <PinIcon
          aria-label='Pinned'
          className='ml-1 size-3 shrink-0 text-muted-foreground'
        />
      ) : null}
      {favicon ? (
        <img
          src={favicon}
          alt=''
          className={pinned ? 'size-4 shrink-0' : 'ml-1 size-4 shrink-0'}
          onError={() => setFavicon(undefined)}
        />
      ) : null}
      <DockviewDefaultTab
        api={props.api}
        containerApi={props.containerApi}
        params={props.params}
        tabLocation={props.tabLocation}
        hideClose={props.params.project === true || pinned}
      />
    </div>
  )
}

function WebsitePanel(props: IDockviewPanelProps<WebsiteParams>) {
  const [visible, setVisible] = useState(props.api.isVisible)
  const [status, setStatus] = useState<'checking' | 'running' | 'unavailable'>(
    props.params.project ? 'checking' : 'running',
  )
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const subscription = props.api.onDidVisibilityChange((event) =>
      setVisible(event.isVisible),
    )
    return () => subscription.dispose()
  }, [props.api])
  useEffect(() => {
    if (!props.params.project) return
    const controller = new AbortController()
    setStatus('checking')
    void fetch(props.params.url, { mode: 'no-cors', signal: controller.signal })
      .then(() => setStatus('running'))
      .catch(() => {
        if (!controller.signal.aborted) setStatus('unavailable')
      })
    return () => controller.abort()
  }, [props.params.project, props.params.url, attempt])
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const refresh = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== props.api.id) return
      if (status !== 'running') {
        setAttempt((value) => value + 1)
        return
      }
      if (window.agentCenterDesktop)
        window.agentCenterDesktop.reloadPreview(`workspace-${props.api.id}`)
      else if (frame.current) frame.current.src = frame.current.src
    }
    window.addEventListener('workspace-refresh-preview', refresh)
    return () => window.removeEventListener('workspace-refresh-preview', refresh)
  }, [props.api.id, status])
  if (status !== 'running') {
    return (
      <div className='flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground'>
        {status === 'checking' ? (
          'Checking project preview…'
        ) : (
          <>
            <p>Project preview is unavailable at {props.params.url}.</p>
            <p>Start the project server, then try again.</p>
            <Button
              variant='outline'
              size='sm'
              onClick={() => setAttempt((value) => value + 1)}
            >
              Retry
            </Button>
          </>
        )}
      </div>
    )
  }
  const previewId = `workspace-${props.api.id}`
  return (
    <div className='flex size-full min-h-0 flex-col'>
      {!props.params.project && window.agentCenterDesktop ? (
        <WebsiteToolbar previewId={previewId} initialUrl={props.params.url} />
      ) : null}
      <div className='flex min-h-0 flex-1'>
        {window.agentCenterDesktop ? (
          <NativePreview
            id={previewId}
            url={props.params.url}
            visible={visible}
            onMetadata={({ title, favicon }) => {
              if (title?.trim() && !props.params.project) props.api.setTitle(title.trim())
              if (favicon !== undefined) {
                try {
                  const icon = new URL(favicon)
                  if (!['http:', 'https:', 'data:'].includes(icon.protocol)) return
                  props.api.updateParameters({
                    ...props.api.getParameters(),
                    favicon: icon.href,
                  })
                } catch {
                  props.api.updateParameters({
                    ...props.api.getParameters(),
                    favicon: undefined,
                  })
                }
              }
            }}
          />
        ) : (
          <iframe
            ref={frame}
            title={props.api.title}
            src={props.params.url}
            className='size-full border-0'
            onLoad={(event) => {
              try {
                const document = event.currentTarget.contentDocument
                if (!document) return
                if (document.title.trim() && !props.params.project)
                  props.api.setTitle(document.title.trim())
                const icon = document.querySelector<HTMLLinkElement>('link[rel~="icon"]')
                props.api.updateParameters({
                  ...props.api.getParameters(),
                  favicon: icon?.href ?? new URL('/favicon.ico', props.params.url).href,
                })
              } catch {
                // Cross-origin frames do not expose their page metadata.
              }
            }}
          />
        )}
      </div>
    </div>
  )
}

const components = { website: WebsitePanel }
const tabComponents = { websiteTab: WebsiteTab }
const AddWebsiteContext = createContext<() => void>(() => {})

function AddWebsiteAction() {
  const open = useContext(AddWebsiteContext)
  return (
    <Button
      variant='ghost'
      size='icon-sm'
      className='mr-1.5'
      aria-label='Add website tab'
      title='Add website tab'
      onClick={open}
    >
      <PlusIcon />
    </Button>
  )
}

export function WorkspaceDock(props: {
  projectName: string
  projectUrl: string
  projectFavicon?: string
}) {
  const dock = useRef<DockviewApi | null>(null)
  const dockElement = useRef<HTMLDivElement>(null)
  const layoutReady = useRef(false)
  const project = useRef({
    name: props.projectName,
    url: props.projectUrl,
    favicon: props.projectFavicon,
  })
  const [restored, setRestored] = useState(false)
  const [adding, setAdding] = useState(false)
  const [address, setAddress] = useState('')
  const [error, setError] = useState('')

  const syncProjectPanel = (): void => {
    const panel = dock.current?.getPanel('project')
    if (!panel) return
    panel.api.setTitle(project.current.name)
    panel.api.updateParameters({
      url: project.current.url,
      project: true,
      ...(project.current.favicon ? { favicon: project.current.favicon } : {}),
    })
  }

  useEffect(() => {
    project.current = {
      name: props.projectName,
      url: props.projectUrl,
      favicon: props.projectFavicon,
    }
    syncProjectPanel()
  }, [props.projectName, props.projectUrl, props.projectFavicon])

  useEffect(() => {
    // Native previews float above the layout and block tab drop targets, so
    // they are hidden while a tab is dragged. Sash resizing leaves them
    // visible: hiding a preview for every resize fires visibilitychange in the
    // page and makes it reflow or re-fetch its content.
    let sashDragging = false
    const updatePreview = (): void => {
      window.dispatchEvent(new Event('workspace-preview-update'))
    }
    const startTabDrag = (): void => {
      document.body.setAttribute('data-workspace-dragging', '')
      updatePreview()
    }
    const endTabDrag = (): void => {
      document.body.removeAttribute('data-workspace-dragging')
      updatePreview()
    }
    const pointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Element) || !event.target.closest('.dv-sash')) return
      sashDragging = true
      updatePreview()
    }
    const pointerEnd = (): void => {
      if (!sashDragging) return
      sashDragging = false
      updatePreview()
    }
    const dragStart = (event: DragEvent): void => {
      if (event.target instanceof Element && dockElement.current?.contains(event.target))
        startTabDrag()
    }
    document.addEventListener('dragstart', dragStart, true)
    document.addEventListener('dragend', endTabDrag, true)
    document.addEventListener('drop', endTabDrag, true)
    document.addEventListener('pointerdown', pointerDown, true)
    window.addEventListener('pointerup', pointerEnd, true)
    window.addEventListener('pointercancel', pointerEnd, true)
    window.addEventListener('blur', endTabDrag)
    return () => {
      endTabDrag()
      document.removeEventListener('dragstart', dragStart, true)
      document.removeEventListener('dragend', endTabDrag, true)
      document.removeEventListener('drop', endTabDrag, true)
      document.removeEventListener('pointerdown', pointerDown, true)
      window.removeEventListener('pointerup', pointerEnd, true)
      window.removeEventListener('pointercancel', pointerEnd, true)
      window.removeEventListener('blur', endTabDrag)
    }
  }, [])

  useEffect(() => {
    const refresh = () => {
      const panel = dock.current?.activePanel
      if (!panel) return
      window.dispatchEvent(
        new CustomEvent('workspace-refresh-preview', { detail: panel.id }),
      )
    }
    const addWebsite = () => setAdding(true)
    window.addEventListener('workspace-refresh-focused-preview', refresh)
    window.addEventListener('workspace-add-website', addWebsite)
    return () => {
      window.removeEventListener('workspace-refresh-focused-preview', refresh)
      window.removeEventListener('workspace-add-website', addWebsite)
    }
  }, [])

  const save = (): void => {
    if (!dock.current || !layoutReady.current) return
    const snapshot = { version: 1, layout: dock.current.toJSON() }
    try {
      window.localStorage.setItem(
        'agent-center-workspace-preview-v1',
        JSON.stringify(snapshot),
      )
    } catch {
      /* Keep the current layout. */
    }
    void Promise.resolve(
      window.agentCenterDesktop?.saveLayout(snapshot, 'workspace'),
    ).catch(() => undefined)
  }

  const togglePin = (props: { panel: IDockviewPanel }): void => {
    const params = (props.panel.params ?? {}) as WebsiteParams
    props.panel.api.updateParameters({
      ...params,
      pinned: params.pinned === true ? undefined : true,
    })
    save()
  }

  const tabMenuItems = (props: {
    panel: IDockviewPanel
  }): (BuiltInContextMenuItem | ReactContextMenuItemConfig)[] => {
    const pinned = ((props.panel.params ?? {}) as WebsiteParams).pinned === true
    return [
      {
        label: pinned ? 'Unpin tab' : 'Pin tab',
        action: () => togglePin({ panel: props.panel }),
      },
      'separator',
      {
        label: 'Close tab',
        action: () => props.panel.api.close(),
        disabled: props.panel.id === 'project' || pinned,
      },
    ]
  }

  const closeAdd = (): void => {
    setAdding(false)
    setAddress('')
    setError('')
  }

  const add = (): void => {
    try {
      const { url } = websiteAddress({ value: address })
      dock.current?.addPanel({
        id: crypto.randomUUID(),
        component: 'website',
        tabComponent: 'websiteTab',
        title: url.hostname,
        params: { url: url.href },
      })
      setAddress('')
      setError('')
      setAdding(false)
    } catch {
      setError('Enter a valid website address.')
    }
  }

  const restore = (event: DockviewReadyEvent): void => {
    void (async () => {
      try {
        let layout: DockviewLayout | null = null
        try {
          const local = window.localStorage.getItem('agent-center-workspace-preview-v1')
          const stored = local ? readWorkspaceLayout({ value: JSON.parse(local) }) : null
          layout = stored ? (stored.layout as unknown as DockviewLayout) : null
        } catch {
          /* Ignore invalid local data. */
        }
        try {
          const stored = readWorkspaceLayout({
            value: await window.agentCenterDesktop?.loadLayout('workspace'),
          })
          if (stored) layout = stored.layout as unknown as DockviewLayout
        } catch {
          /* Keep the local copy. */
        }
        if (layout) {
          // The stored project URL can name a port from a previous app run, so
          // rewrite it before the restored panel starts loading.
          const savedProject = (
            layout as { panels?: Record<string, { title?: string; params?: unknown }> }
          ).panels?.project
          if (savedProject) {
            const savedParams = (savedProject.params ?? {}) as WebsiteParams
            savedProject.title = project.current.name
            savedProject.params = {
              ...savedParams,
              url: project.current.url,
              project: true,
              ...(project.current.favicon ? { favicon: project.current.favicon } : {}),
            }
          }
          try {
            event.api.fromJSON(layout)
          } catch {
            event.api.clear()
          }
        }
        if (!event.api.getPanel('project')) {
          event.api.addPanel({
            id: 'project',
            component: 'website',
            tabComponent: 'websiteTab',
            title: project.current.name,
            params: {
              url: project.current.url,
              project: true,
              ...(project.current.favicon ? { favicon: project.current.favicon } : {}),
            },
          })
        }
        syncProjectPanel()
        event.api.onDidLayoutChange(() => {
          window.dispatchEvent(new Event('workspace-preview-update'))
          save()
        })
        layoutReady.current = true
        setRestored(true)
      } catch {
        // The workspace can close before the saved layout finishes loading.
      }
    })()
  }

  const ready = (event: DockviewReadyEvent): void => {
    dock.current = event.api
    restore(event)
  }

  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      {adding ? (
        <form
          className='flex gap-2 border-b border-border p-2'
          onSubmit={(event) => {
            event.preventDefault()
            add()
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            closeAdd()
          }}
        >
          <Input
            aria-label='Website address'
            placeholder='https://example.com'
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            autoFocus
          />
          <Button type='submit' size='sm'>
            Open
          </Button>
          <Button type='button' variant='ghost' size='sm' onClick={closeAdd}>
            Cancel
          </Button>
          {error ? (
            <p role='alert' className='text-sm text-destructive'>
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
      <div ref={dockElement} className='min-h-0 flex-1'>
        <AddWebsiteContext.Provider
          value={() => {
            if (!restored) return
            if (adding) closeAdd()
            else setAdding(true)
          }}
        >
          <DockviewReact
            className='size-full agent-center-subtabs'
            theme={themeDark}
            components={components}
            tabComponents={tabComponents}
            rightHeaderActionsComponent={AddWebsiteAction}
            getTabContextMenuItems={(params) => tabMenuItems({ panel: params.panel })}
            onReady={ready}
          />
        </AddWebsiteContext.Provider>
      </div>
    </div>
  )
}
