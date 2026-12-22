import { useEffect, type RefObject } from 'react'
import type { DockviewApi, IDockviewPanel } from 'dockview-react'

type DockviewGroup = NonNullable<DockviewApi['activeGroup']>
type DockviewOwner = {
  container: HTMLElement
  api: RefObject<DockviewApi | null>
}

const owners = new Set<DockviewOwner>()
let listening = false

function isVisible(element: HTMLElement): boolean {
  if (element.offsetParent === null) return false
  const style = getComputedStyle(element)
  return style.visibility !== 'hidden' && style.display !== 'none'
}

function focusActiveContent(props: {
  group: DockviewGroup
  panel: IDockviewPanel | undefined
}): void {
  const element = props.panel?.view.content.element
  const targets = element?.querySelectorAll<HTMLElement>(
    '.xterm-helper-textarea, .cm-content',
  )
  const target = targets ? Array.from(targets).find(isVisible) : undefined
  if (target) {
    target.focus()
    return
  }
  props.group.model.focusContent()
}

function cycleGroup(props: { group: DockviewGroup; delta: number }): void {
  const panels = props.group.panels
  if (!panels.length) return
  const activeId = props.group.activePanel?.id
  const current = activeId ? panels.findIndex((panel) => panel.id === activeId) : -1
  const next =
    current === -1
      ? props.delta > 0
        ? 0
        : panels.length - 1
      : (current + props.delta + panels.length) % panels.length
  const panel = panels[next]
  panel?.api.setActive()
  // Keep keyboard focus in this dock while the newly active panel becomes visible.
  props.group.model.focusContent()
  if (!panel) return
  const id = panel.id
  requestAnimationFrame(() => {
    if (props.group.activePanel?.id === id)
      focusActiveContent({ group: props.group, panel })
  })
}

/**
 * Ctrl+Tab cycles the tabs of the dock that currently owns focus. A single
 * capture listener runs before the focused editor or terminal sees the key,
 * and the innermost registered dock wins so nested docks cycle their own tabs.
 */
function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Tab' || !event.ctrlKey || event.metaKey || event.altKey) return
  if (event.isComposing) return
  const target = event.target
  if (!(target instanceof Node)) return
  let owner: DockviewOwner | undefined
  owners.forEach((candidate) => {
    if (!candidate.container.contains(target)) return
    if (!owner || owner.container.contains(candidate.container)) owner = candidate
  })
  if (!owner) return
  const api = owner.api.current
  if (!api) return
  event.preventDefault()
  event.stopPropagation()
  const group = api.activeGroup ?? api.groups[0]
  if (group) cycleGroup({ group, delta: event.shiftKey ? -1 : 1 })
}

function listen(): void {
  if (listening) return
  window.addEventListener('keydown', onKeyDown, true)
  listening = true
}

export function useDockviewTabNavigation<T extends HTMLElement>(props: {
  api: RefObject<DockviewApi | null>
  container: RefObject<T | null>
}): void {
  useEffect(() => {
    const container = props.container.current
    if (!container) return
    const owner = { container, api: props.api }
    owners.add(owner)
    listen()
    return () => {
      owners.delete(owner)
    }
  }, [props.api, props.container])
}
