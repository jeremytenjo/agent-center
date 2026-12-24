import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import type { DockviewApi, IDockviewPanel } from 'dockview-react'

import { useDockShortcuts } from '../../src/modules/workspace/ui/DockableWorkspace/useDockShortcuts/useDockShortcuts'
import { useWorkspaceDockEvents } from '../../src/pages/WorkspacePage/useWorkspaceDockEvents/useWorkspaceDockEvents'
import {
  useBrowserBridgeEvents,
  useBrowserWindowEvents,
} from '../../src/pages/GlobalBrowserPage/useGlobalBrowserEvents/useGlobalBrowserEvents'
import {
  GLOBAL_PREVIEW_PREFIX,
  type BrowserDockRefs,
} from '../../src/pages/GlobalBrowserPage/globalBrowserDock/globalBrowserDock'
import { useDockTabCycle } from '../../src/utils/navigation/useDockTabCycle/useDockTabCycle'

type BridgeListeners = {
  newTab: Set<(request: { id: string }) => void>
  closeTab: Set<(request: { id: string }) => void>
  reopenTab: Set<(request?: { id?: string }) => void>
  cycleTab: Set<(direction: 'next' | 'previous', request?: { id?: string }) => void>
  closeActive: Set<() => void>
}

function createFakeBridge() {
  const listeners: BridgeListeners = {
    newTab: new Set(),
    closeTab: new Set(),
    reopenTab: new Set(),
    cycleTab: new Set(),
    closeActive: new Set(),
  }
  const bridge = {
    removePreview: vi.fn(),
    saveLayout: vi.fn(),
    onPreviewState: () => () => {},
    onPreviewNewTabRequest: (cb: (request: { id: string }) => void) => {
      listeners.newTab.add(cb)
      return () => listeners.newTab.delete(cb)
    },
    onPreviewCloseTabRequest: (cb: (request: { id: string }) => void) => {
      listeners.closeTab.add(cb)
      return () => listeners.closeTab.delete(cb)
    },
    onPreviewReopenTab: (cb: (request?: { id?: string }) => void) => {
      listeners.reopenTab.add(cb)
      return () => listeners.reopenTab.delete(cb)
    },
    onPreviewCycleSectionTab: (
      cb: (direction: 'next' | 'previous', request?: { id?: string }) => void,
    ) => {
      listeners.cycleTab.add(cb)
      return () => listeners.cycleTab.delete(cb)
    },
    onCloseActiveTab: (cb: () => void) => {
      listeners.closeActive.add(cb)
      return () => listeners.closeActive.delete(cb)
    },
  }
  return { bridge, listeners }
}

type FakePanel = {
  id: string
  params: Record<string, unknown>
  closed: boolean
  active: boolean
  group: { id: string; panels: FakePanel[]; activePanel?: FakePanel }
  view: { contentComponent: string; content: { element: HTMLElement } }
  api: {
    id: string
    close: () => void
    setActive: () => void
    group: { id: string }
    updateParameters: (next: Record<string, unknown>) => void
  }
  toJSON: () => { id: string; title: string; params: Record<string, unknown> }
}

function createFakeDock(panelSpecs: { id: string; url: string; project?: boolean }[]) {
  const panels: FakePanel[] = []
  const group: { id: string; panels: FakePanel[]; activePanel?: FakePanel } = {
    id: 'group-1',
    panels,
  }
  const makePanel = (spec: { id: string; url: string; project?: boolean }): FakePanel => {
    const contentEl = document.createElement('div')
    const panel: FakePanel = {
      id: spec.id,
      params: { url: spec.url, ...(spec.project ? { project: true } : {}) },
      closed: false,
      active: false,
      group,
      view: { contentComponent: 'website', content: { element: contentEl } },
      api: {
        id: spec.id,
        group: { id: group.id },
        close: () => {
          panel.closed = true
          const idx = panels.indexOf(panel)
          if (idx >= 0) panels.splice(idx, 1)
          if (group.activePanel === panel) group.activePanel = panels[panels.length - 1]
        },
        setActive: () => {
          group.activePanel = panel
        },
        updateParameters: (next) => {
          panel.params = next
        },
      },
      toJSON: () => ({ id: spec.id, title: spec.id, params: panel.params }),
    }
    return panel
  }
  for (const spec of panelSpecs) panels.push(makePanel(spec))
  group.activePanel = panels[panels.length - 1]

  const added: { id: string; url?: string }[] = []
  const api = {
    get activePanel() {
      return group.activePanel as unknown as IDockviewPanel | undefined
    },
    get activeGroup() {
      return group
    },
    get groups() {
      return [group]
    },
    get panels() {
      return panels
    },
    getPanel: (id: string) =>
      panels.find((p) => p.id === id) as unknown as IDockviewPanel | undefined,
    addPanel: (options: { id: string; params?: { url?: string } }) => {
      const created = makePanel({
        id: options.id,
        url: options.params?.url ?? 'about:blank',
      })
      panels.push(created)
      group.activePanel = created
      added.push({ id: options.id, url: options.params?.url })
      return created as unknown as IDockviewPanel
    },
    toJSON: () => ({ panels: panels.map((p) => p.id) }),
  } as unknown as DockviewApi

  return { api, panels, group, added }
}

function Harness(props: {
  projectDock: ReturnType<typeof createFakeDock>
  globalDock: ReturnType<typeof createFakeDock>
  projectAdded: string[]
  projectReopened: number[]
}) {
  const outerApi = useRef({
    activePanel: { id: 'main' },
    getPanel: () => undefined,
  } as unknown as DockviewApi)
  const projectDockRef = useRef<DockviewApi | null>(props.projectDock.api)
  const projectDockEl = useRef<HTMLDivElement>(null)
  const projectActive = useRef(true)
  const projectLayoutReady = useRef(true)

  useDockShortcuts({ apiRef: outerApi })
  useDockTabCycle({
    api: projectDockRef,
    container: projectDockEl,
    previewPrefix: 'workspace-main-',
  })
  useWorkspaceDockEvents({
    workspaceId: 'main',
    dock: projectDockRef,
    dockElement: projectDockEl,
    active: projectActive,
    layoutReady: projectLayoutReady,
    addWebsiteTab: (tab) => {
      props.projectAdded.push(tab.groupId ?? 'default')
    },
    openFile: () => {},
    reopenClosedTab: () => {
      props.projectReopened.push(1)
    },
  })

  const globalDockRef = useRef<DockviewApi | null>(props.globalDock.api)
  const globalDockEl = useRef<HTMLDivElement>(null)
  const globalRefs: BrowserDockRefs = {
    dock: globalDockRef,
    dockElement: globalDockEl,
    layoutReady: useRef(true),
    applyingExternalLayout: useRef(false),
    lastLayoutJson: useRef(null),
    closedTabs: useRef([
      {
        id: 'g-closed',
        title: 'Closed Global Tab',
        params: { url: 'https://example.com/closed' },
      },
    ]),
    closeRequestAt: useRef(0),
  }
  useDockTabCycle({
    api: globalDockRef,
    container: globalDockEl,
    previewPrefix: GLOBAL_PREVIEW_PREFIX,
    onlyWhenFocused: true,
  })
  useBrowserBridgeEvents({ refs: globalRefs, embedded: true })
  useBrowserWindowEvents({ refs: globalRefs, embedded: true })

  return (
    <div style={{ display: 'flex', width: 800, height: 400 }}>
      <div
        ref={projectDockEl}
        data-testid='project-dock'
        tabIndex={-1}
        style={{ width: 400, height: 400 }}
      >
        <input data-testid='project-input' />
      </div>
      <div data-global-browser='embedded' style={{ width: 400, height: 400 }}>
        <div
          ref={globalDockEl}
          data-testid='global-dock'
          tabIndex={-1}
          style={{ width: 400, height: 400 }}
        >
          <input data-testid='global-input' />
        </div>
      </div>
    </div>
  )
}

let listeners: BridgeListeners

beforeEach(() => {
  const fake = createFakeBridge()
  listeners = fake.listeners
  ;(window as unknown as { agentCenterDesktop?: unknown }).agentCenterDesktop =
    fake.bridge
})

afterEach(() => {
  delete (window as unknown as { agentCenterDesktop?: unknown }).agentCenterDesktop
})

test('Cmd+W from embedded global browser preview closes the global tab, not the project browser tab', async () => {
  const projectDock = createFakeDock([
    { id: 'project', url: 'http://localhost:3000', project: true },
    { id: 'p2', url: 'https://project.test/2' },
  ])
  const globalDock = createFakeDock([
    { id: 'g1', url: 'https://google.com/1' },
    { id: 'g2', url: 'https://google.com/2' },
  ])
  const projectAdded: string[] = []
  const projectReopened: number[] = []

  const screen = await render(
    <Harness
      projectDock={projectDock}
      globalDock={globalDock}
      projectAdded={projectAdded}
      projectReopened={projectReopened}
    />,
  )
  await expect.element(screen.getByTestId('global-dock')).toBeVisible()
  await expect.poll(() => listeners.closeTab.size).toBeGreaterThan(0)

  // First Cmd+W comes from the native preview of global tab g2.
  for (const cb of listeners.closeTab) cb({ id: 'workspace-global-g2' })

  expect(globalDock.panels.map((p) => p.id)).toEqual(['g1'])
  expect(projectDock.panels.map((p) => p.id)).toEqual(['project', 'p2'])
  // Focus stays inside the global browser dock so a follow-up Cmd+W also targets it.
  const globalDockEl = screen.getByTestId('global-dock').element()
  expect(globalDockEl.contains(document.activeElement)).toBe(true)

  // Wait past the 80ms close debounce, then press Cmd+W via DOM keydown.
  await new Promise((resolve) => setTimeout(resolve, 90))
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'w', metaKey: true, cancelable: true }),
  )

  expect(globalDock.panels.map((p) => p.id)).toEqual([])
  expect(projectDock.panels.map((p) => p.id)).toEqual(['project', 'p2'])
})

test('Cmd+W from project browser preview closes the project tab, not the global browser tab', async () => {
  const projectDock = createFakeDock([
    { id: 'project', url: 'http://localhost:3000', project: true },
    { id: 'p2', url: 'https://project.test/2' },
  ])
  const globalDock = createFakeDock([
    { id: 'g1', url: 'https://google.com/1' },
    { id: 'g2', url: 'https://google.com/2' },
  ])

  const screen = await render(
    <Harness
      projectDock={projectDock}
      globalDock={globalDock}
      projectAdded={[]}
      projectReopened={[]}
    />,
  )
  await expect.element(screen.getByTestId('global-input')).toBeVisible()
  await expect.poll(() => listeners.closeTab.size).toBeGreaterThan(0)

  // Even if DOM focus was previously in the global browser, a preview shortcut from
  // the project browser closes the project tab and moves focus out of global browser.
  ;(screen.getByTestId('global-input').element() as HTMLInputElement).focus()
  for (const cb of listeners.closeTab) cb({ id: 'workspace-main-p2' })

  expect(projectDock.panels.map((p) => p.id)).toEqual(['project'])
  expect(globalDock.panels.map((p) => p.id)).toEqual(['g1', 'g2'])
})

test('Cmd+T, Cmd+Shift+T, Cmd+R, and Ctrl+Tab target the focused embedded global browser', async () => {
  const projectDock = createFakeDock([
    { id: 'project', url: 'http://localhost:3000', project: true },
    { id: 'p2', url: 'https://project.test/2' },
  ])
  const globalDock = createFakeDock([
    { id: 'g1', url: 'https://google.com/1' },
    { id: 'g2', url: 'https://google.com/2' },
  ])
  const projectAdded: string[] = []
  const projectReopened: number[] = []

  const screen = await render(
    <Harness
      projectDock={projectDock}
      globalDock={globalDock}
      projectAdded={projectAdded}
      projectReopened={projectReopened}
    />,
  )
  await expect.element(screen.getByTestId('global-dock')).toBeVisible()
  await expect.poll(() => listeners.closeTab.size).toBeGreaterThan(0)

  // New tab from global preview
  for (const cb of listeners.newTab) cb({ id: 'workspace-global-g2' })
  expect(globalDock.added).toHaveLength(1)
  expect(projectAdded).toHaveLength(0)

  // Reopen closed tab from global preview
  for (const cb of listeners.reopenTab) cb({ id: 'workspace-global-g2' })
  expect(globalDock.panels.some((p) => p.id === 'g-closed')).toBe(true)
  expect(projectReopened).toHaveLength(0)

  // Cycle tabs from global preview: only global browser cycles, project browser stays on p2.
  const beforeGlobal = globalDock.api.activePanel?.id
  const beforeProject = projectDock.api.activePanel?.id
  for (const cb of listeners.cycleTab) cb('next', { id: 'workspace-global-g1' })
  expect(globalDock.api.activePanel?.id).not.toBe(beforeGlobal)
  expect(projectDock.api.activePanel?.id).toBe(beforeProject)

  // DOM Cmd+R while focused in global browser refreshes the global preview, not project.
  const refreshed: string[] = []
  const onRefresh = (event: Event) => {
    refreshed.push(String((event as CustomEvent).detail))
  }
  window.addEventListener('workspace-refresh-preview', onRefresh)
  ;(screen.getByTestId('global-input').element() as HTMLInputElement).focus()
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'r', metaKey: true, cancelable: true }),
  )
  window.removeEventListener('workspace-refresh-preview', onRefresh)

  expect(refreshed).toHaveLength(1)
  expect(refreshed[0]?.startsWith(GLOBAL_PREVIEW_PREFIX)).toBe(true)
})
