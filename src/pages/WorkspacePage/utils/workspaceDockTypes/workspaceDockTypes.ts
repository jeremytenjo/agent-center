import type { DockviewApi } from 'dockview-react'

export type DockviewLayout = Parameters<DockviewApi['fromJSON']>[0]

export type ClosedTab = {
  id: string
  component: string
  tabComponent?: string
  title?: string
  params?: Record<string, unknown>
  renderer?: 'always' | 'onlyWhenVisible'
  groupId?: string
}

export type Ref<T> = { current: T }

export type AddWebsiteTab = (props: {
  id?: string
  groupId?: string
  url?: string
  title?: string
  /** Adds the tab without activating it. */
  inactive?: boolean
}) => void

export type WorkspaceProjectPanel = {
  name: string
  url: string
  favicon?: string
  starting: boolean
  message?: string
  workspaceId?: string
  workspaceName?: string
}
