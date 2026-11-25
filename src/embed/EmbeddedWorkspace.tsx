import { useEffect, useRef, useState } from 'react'
import {
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelProps,
} from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import { PlusIcon } from 'lucide-react'

import {
  PreviewPanel,
  type PreviewTarget,
} from '../components/PreviewWorkspace/PreviewWorkspace'
import { useDockviewTabNavigation } from '../hooks/useDockviewTabNavigation/useDockviewTabNavigation'
import { Button } from '../components/ui/button'

function MainPanel(
  props: IDockviewPanelProps<{ appContainer: HTMLElement; originalParent: HTMLElement }>,
) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    host.current?.appendChild(props.params.appContainer)
    return () => {
      props.params.originalParent.appendChild(props.params.appContainer)
    }
  }, [props.params.appContainer, props.params.originalParent])
  return <div ref={host} className='h-full min-h-0 overflow-auto' />
}

function MainTab() {
  return <span className='px-3 text-xs'>App</span>
}

const components = { app: MainPanel, preview: PreviewPanel }
const tabComponents = { main: MainTab }

export function EmbeddedWorkspace(props: { appContainer: HTMLElement }) {
  const api = useRef<DockviewApi | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const [target, setTarget] = useState<PreviewTarget | null>(null)
  useDockviewTabNavigation({ api, container })
  const addPreview = (next: PreviewTarget): void => {
    api.current?.addPanel({
      id: crypto.randomUUID(),
      component: 'preview',
      title: next.name,
      params: { target: next },
    })
  }
  useEffect(() => {
    const open = (event: Event): void => {
      const next = (event as CustomEvent<PreviewTarget>).detail
      setTarget(next)
      addPreview(next)
    }
    window.addEventListener('agent-center:open-preview', open)
    return () => window.removeEventListener('agent-center:open-preview', open)
  }, [])
  const onReady = (event: DockviewReadyEvent): void => {
    api.current = event.api
    const originalParent = props.appContainer.parentElement
    if (!originalParent) return
    event.api.addPanel({
      id: 'app',
      component: 'app',
      tabComponent: 'main',
      title: 'App',
      renderer: 'always',
      params: { appContainer: props.appContainer, originalParent },
    })
  }
  return (
    <div className='dark flex h-full min-h-0 flex-col bg-background text-foreground'>
      <div className='flex items-center justify-between border-b px-2 py-1'>
        <span className='px-2 text-xs text-muted-foreground'>Workspace</span>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={!target}
          onClick={() => {
            if (target) addPreview(target)
          }}
        >
          <PlusIcon />
          New preview tab
        </Button>
      </div>
      <div ref={container} className='min-h-0 flex-1'>
        <DockviewReact
          theme={themeDark}
          components={components}
          tabComponents={tabComponents}
          onReady={onReady}
        />
      </div>
    </div>
  )
}
