import { useEffect, useRef } from 'react'

declare global {
  interface Window {
    agentCenterDesktop?: {
      loadLayout: () => Promise<unknown>
      saveLayout: (layout: unknown) => Promise<void>
      listProjects: () => Promise<{ projects: { name: string; path: string; available: boolean; favicon?: string }[] }>
      openProject: (path: string) => Promise<void>
      createProject: () => Promise<unknown>
      showProjects: () => Promise<void>
      chooseProject: () => Promise<void>
      createPreview: (props: { id: string; url: string }) => Promise<void>
      setPreviewBounds: (props: { id: string; bounds: { x: number; y: number; width: number; height: number }; visible: boolean }) => void
      removePreview: (id: string) => void
    }
  }
}

export function NativePreview(props: { id: string; url: string }) {
  const element = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let disposed = false
    const bridge = window.agentCenterDesktop
    if (!bridge) return
    const update = (): void => {
      if (!element.current || disposed) return
      const rect = element.current.getBoundingClientRect()
      const visible = rect.width > 0 && rect.height > 0 && getComputedStyle(element.current).visibility !== 'hidden' && !document.querySelector('[role=dialog][data-state=open]')
      bridge.setPreviewBounds({ id: props.id, bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, visible })
    }
    void bridge.createPreview({ id: props.id, url: props.url }).then(update).catch(() => undefined)
    const observer = new ResizeObserver(update)
    if (element.current) observer.observe(element.current)
    const mutations = new MutationObserver(update)
    mutations.observe(document.body, { attributes: true, childList: true, subtree: true, attributeFilter: ['class', 'style', 'hidden', 'data-state'] })
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => { disposed = true; observer.disconnect(); mutations.disconnect(); window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); bridge.removePreview(props.id) }
  }, [props.id, props.url])
  return <div ref={element} className="min-h-0 w-full flex-1" />
}
