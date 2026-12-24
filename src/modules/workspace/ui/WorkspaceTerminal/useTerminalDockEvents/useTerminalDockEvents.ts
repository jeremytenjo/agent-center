import { useEffect, type RefObject } from 'react'
import type { DockviewApi } from 'dockview-react'
import {
  subscribePreviewTerminalRun,
  takePreviewTerminalRun,
} from '../../../lib/previewTerminalRun/previewTerminalRun'
import { getNpmScriptRun } from '../../../lib/npmScriptRuns/npmScriptRuns'
import type { TerminalRun } from '../utils/runTerminalScript/runTerminalScript'

/** Window events, preview requests and observers that drive the terminal dock. */
export function useTerminalDockEvents(props: {
  workspaceId: string
  element: RefObject<HTMLDivElement | null>
  dock: RefObject<DockviewApi | null>
  ready: RefObject<boolean>
  add: () => void
  save: () => void
  runScript: (run: TerminalRun) => void
}) {
  const { workspaceId, element, dock, ready, add, save, runScript } = props
  useEffect(() => {
    const addTerminal = () => add()
    const closeActiveTerminal = () => {
      const panel = dock.current?.activePanel
      if (!panel) return
      window.dispatchEvent(
        new CustomEvent('workspace-terminal-close', { detail: panel.id }),
      )
      panel.api.close()
    }
    window.addEventListener('workspace-add-terminal', addTerminal)
    window.addEventListener('workspace-close-active-terminal-tab', closeActiveTerminal)
    return () => {
      window.removeEventListener('workspace-add-terminal', addTerminal)
      window.removeEventListener(
        'workspace-close-active-terminal-tab',
        closeActiveTerminal,
      )
    }
  }, [])
  useEffect(() => {
    const target = element.current
    if (!target || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        if (!dock.current || !ready.current) return
        const run = getNpmScriptRun('dev', workspaceId)
        const panel = run ? dock.current.getPanel(run.panelId) : undefined
        if (panel) panel.api.setActive()
      },
      { threshold: 0.2 },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [workspaceId])

  useEffect(() => {
    if (!element.current || typeof ResizeObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => save(), 200)
    })
    observer.observe(element.current)
    return () => {
      observer.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    const start = () => {
      if (!ready.current) return
      const preview = takePreviewTerminalRun({ workspaceId }).request
      if (preview)
        runScript({ ...preview, background: true, preview: true, previewStart: true })
    }
    const unsubscribe = subscribePreviewTerminalRun(start)
    start()
    return unsubscribe
  }, [runScript, workspaceId])

  useEffect(() => {
    const run = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          title?: unknown
          command?: unknown
          script?: unknown
          forceNew?: unknown
          background?: unknown
          previewStart?: unknown
        }>
      ).detail
      if (typeof detail?.title !== 'string' || typeof detail.command !== 'string') return
      runScript({
        title: detail.title,
        command: detail.command,
        script: typeof detail.script === 'string' ? detail.script : undefined,
        forceNew: detail.forceNew === true,
        background: detail.background === true,
        previewStart: detail.previewStart === true,
      })
    }
    window.addEventListener('workspace-terminal-run', run)
    return () => window.removeEventListener('workspace-terminal-run', run)
  }, [runScript])
}
