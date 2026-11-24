import { createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import '../styles.css'

import { setProjectStorageScope } from '../lib/projectStorage/projectStorage'
import { configureEmbeddedApp } from '../lib/agentFeatureUrl'
import { setApiBase } from '../utils/api'

export type AgentSidebarEmbedOptions = {
  container: HTMLElement
  /** Origin of the Agent Center server, for example http://127.0.0.1:5174. */
  apiBase: string
  /** Origin of the standalone app, when it differs from the API origin. */
  standaloneUrl?: string
  workspaceContainer?: HTMLElement
  appContainer?: HTMLElement
}

const roots = new WeakMap<HTMLElement, { root: Root; cancel: () => void }>()

/**
 * Mount the Agent Center agents sidebar into a host app on the web. The host
 * keeps its own routing; links to pages the sidebar cannot render open the
 * standalone app in a new tab.
 */
export function mount(options: AgentSidebarEmbedOptions): { unmount: () => void } {
  const apiBase = options.apiBase.replace(/\/+$/, '')
  const standaloneUrl = (options.standaloneUrl ?? apiBase).replace(/\/+$/, '')
  setApiBase(apiBase)
  configureEmbeddedApp({ standaloneUrl })
  const existing = roots.get(options.container)
  if (existing) {
    existing.cancel()
    existing.root.unmount()
  }
  const root = createRoot(options.container)
  let workspaceRoot: Root | undefined
  let cancelled = false
  roots.set(options.container, {
    root,
    cancel: () => {
      cancelled = true
      workspaceRoot?.unmount()
    },
  })
  void (async () => {
    const scope = await fetch(`${apiBase}/api/project/storage-scope`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Project scope unavailable')
        return ((await response.json()) as { scope: string }).scope
      })
      .catch(() => `unavailable-${crypto.randomUUID()}`)
    if (cancelled) return
    setProjectStorageScope({ scope })
    const [{ AgentSidebar }, { NewFeatureDialog }, { EmbeddedWorkspace }] =
      await Promise.all([
        import('../pages/AgentCenterPage/AgentCenterPage'),
        import('../components/NewFeatureDialog/NewFeatureDialog'),
        import('./EmbeddedWorkspace'),
      ])
    if (cancelled) return
    function EmbeddedSidebar() {
      const [open, setOpen] = useState(false)
      const [createdFeatureId, setCreatedFeatureId] = useState<string | null>(null)
      return createElement(
        'div',
        { className: 'dark bg-background text-foreground', style: { height: '100%' } },
        createElement(AgentSidebar, {
          onCreateFeature: () => setOpen(true),
          createdFeatureId,
        }),
        createElement(NewFeatureDialog, {
          open,
          onOpenChange: setOpen,
          onCreated: setCreatedFeatureId,
        }),
      )
    }

    root.render(createElement(EmbeddedSidebar))
    if (options.workspaceContainer && options.appContainer) {
      workspaceRoot = createRoot(options.workspaceContainer)
      workspaceRoot.render(
        createElement(EmbeddedWorkspace, { appContainer: options.appContainer }),
      )
    }
  })()

  return {
    unmount: () => {
      cancelled = true
      workspaceRoot?.unmount()
      root.unmount()
      if (roots.get(options.container)?.root === root) roots.delete(options.container)
    },
  }
}
