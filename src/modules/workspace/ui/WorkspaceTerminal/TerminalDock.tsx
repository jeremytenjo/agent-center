import { useCallback, useEffect, useRef } from 'react'
import {
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
} from 'dockview-react'
import { cn } from 'cn'
import { panelTabsClassName } from '../../../../components/ui/PanelTab/PanelTab'
import { useDockviewTabNavigation } from '../../../../utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { useDockTabCycle } from '../../../../utils/navigation/useDockTabCycle/useDockTabCycle'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import { takePreviewTerminalRun } from '../../lib/previewTerminalRun/previewTerminalRun'
import { stopNpmScriptRun } from '../../lib/npmScriptRuns/npmScriptRuns'
import { prepareTerminalLayout } from './utils/prepareTerminalLayout/prepareTerminalLayout'
import {
  saveTerminalLayout,
  loadTerminalLayout,
} from './utils/terminalLayoutStore/terminalLayoutStore'
import {
  runTerminalScript,
  type TerminalRun,
} from './utils/runTerminalScript/runTerminalScript'
import {
  AddTerminalAction,
  AddTerminalContext,
  TerminalPanel,
  TerminalTab,
} from './TerminalDockParts/TerminalDockParts'
import { useTerminalDockEvents } from './useTerminalDockEvents/useTerminalDockEvents'

const components = { terminal: TerminalPanel }

export function TerminalDock() {
  const workspaceId = useActiveWorkspaceId()
  const element = useRef<HTMLDivElement>(null)
  const dock = useRef<DockviewApi | null>(null)
  const ready = useRef(false)
  const effectGeneration = useRef(0)
  useDockTabCycle({ api: dock, container: element })
  const pendingRuns = useRef<TerminalRun[]>([])
  useDockviewTabNavigation({ api: dock, container: element })
  const add = () => {
    if (!dock.current || !ready.current) return
    dock.current.addPanel({
      id: crypto.randomUUID(),
      component: 'terminal',
      title: `Terminal ${dock.current.panels.length + 1}`,
      params: { defaultTitle: `Terminal ${dock.current.panels.length + 1}` },
      renderer: 'always',
    })
  }
  const runScript = useCallback(
    (run: TerminalRun) => {
      if (!dock.current || !ready.current) {
        pendingRuns.current.push(run)
        return
      }
      runTerminalScript({ api: dock.current, workspaceId, run })
    },
    [workspaceId],
  )
  const save = () => {
    if (
      !dock.current ||
      !ready.current ||
      dock.current.panels.length === 0 ||
      !element.current?.clientWidth ||
      !element.current.clientHeight
    )
      return
    saveTerminalLayout({ api: dock.current, workspaceId })
  }
  const onReady = (event: DockviewReadyEvent) => {
    dock.current = event.api
    void (async () => {
      const layout = await loadTerminalLayout({ workspaceId })
      if (dock.current !== event.api) return
      if (layout) {
        try {
          event.api.fromJSON(
            prepareTerminalLayout({ layout: layout.layout })
              .layout as unknown as Parameters<DockviewApi['fromJSON']>[0],
          )
        } catch {
          event.api.clear()
        }
      }
      if (event.api.panels.length === 0)
        event.api.addPanel({
          id: 'terminal-default',
          component: 'terminal',
          title: 'Terminal 1',
          params: { defaultTitle: 'Terminal 1' },
          renderer: 'always',
        })
      ready.current = true
      const pending = pendingRuns.current
      pendingRuns.current = []
      pending.forEach((run) => runScript(run))
      const preview = takePreviewTerminalRun({ workspaceId }).request
      if (preview)
        runScript({ ...preview, background: true, preview: true, previewStart: true })
      event.api.onDidLayoutChange(save)
      event.api.onDidRemovePanel((panel) => {
        stopNpmScriptRun(panel.id, workspaceId)
        if (ready.current && event.api.panels.length === 0) add()
      })
      save()
    })()
  }
  useTerminalDockEvents({ workspaceId, element, dock, ready, add, save, runScript })

  useEffect(() => {
    const generation = ++effectGeneration.current
    const finish = () => {
      save()
    }
    window.addEventListener('pagehide', finish)
    return () => {
      window.removeEventListener('pagehide', finish)
      finish()
      queueMicrotask(() => {
        if (effectGeneration.current !== generation) return
        ready.current = false
        dock.current = null
      })
    }
  }, [])
  return (
    <div ref={element} className='size-full min-h-0 min-w-0 overflow-hidden'>
      <AddTerminalContext.Provider value={add}>
        <DockviewReact
          className={cn('size-full', panelTabsClassName)}
          theme={themeDark}
          components={components}
          defaultTabComponent={TerminalTab}
          defaultRenderer='always'
          disableFloatingGroups
          rightHeaderActionsComponent={AddTerminalAction}
          onReady={onReady}
        />
      </AddTerminalContext.Provider>
    </div>
  )
}
