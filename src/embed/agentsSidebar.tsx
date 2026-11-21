import { createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import '../styles.css'

import { EmbeddedWorkspace } from './EmbeddedWorkspace'
import { AgentSidebar } from '../pages/AgentCenterPage/AgentCenterPage'
import { NewFeatureDialog } from '../components/NewFeatureDialog/NewFeatureDialog'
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

const roots = new WeakMap<HTMLElement, Root>()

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
  if (existing) existing.unmount()
  const root = createRoot(options.container)
  roots.set(options.container, root)
  root.render(createElement(EmbeddedSidebar))
  let workspaceRoot: Root | undefined
  if (options.workspaceContainer && options.appContainer) {
    workspaceRoot = createRoot(options.workspaceContainer)
    workspaceRoot.render(
      createElement(EmbeddedWorkspace, { appContainer: options.appContainer }),
    )
  }
  return {
    unmount: () => {
      workspaceRoot?.unmount()
      root.unmount()
      roots.delete(options.container)
    },
  }
}
