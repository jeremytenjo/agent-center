import { Fragment, useEffect, useState } from 'react'
import useSWR from 'swr'
import { useHostCapability } from '../../../utils/host/host/hostCapabilities'
import {
  ArrowRightLeftIcon,
  BotIcon,
  CodeIcon,
  Columns3Icon,
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  HomeIcon,
  LayersIcon,
  ListChecksIcon,
  MessageCircleMoreIcon,
  PanelLeftIcon,
  PenLineIcon,
  PinIcon,
  RefreshCwIcon,
  RotateCwIcon,
  SettingsIcon,
  SmartphoneIcon,
  TerminalIcon,
} from 'lucide-react'

import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '../../../components/ui/command'
import {
  KEYBOARD_SHORTCUTS_PATH,
  formatShortcut,
  isMacPlatform,
  resolveKeyboardShortcuts,
} from '../../../utils/navigation/keyboardShortcuts/keyboardShortcuts'
import type { AgentType } from '../../../schemas/agentType.schema'
import {
  type KeyboardShortcutActionId,
  type KeyboardShortcutsResponse,
  keyboardShortcutsResponseSchema,
} from '../../../schemas/keyboardShortcut.schema'
import { apiGet } from '../../../utils/api/api/api'
import {
  readCommandBarRecents,
  recordCommandBarRecent,
} from '../../../utils/navigation/commandBarRecents/commandBarRecents'
import { buildAgentTypeCommands } from './utils/buildAgentTypeCommands/buildAgentTypeCommands'
import { buildWebSearchUrl } from './utils/buildWebSearchUrl/buildWebSearchUrl'
import {
  commandBarFilter,
  CommandBarSearchInput,
  CommandBarWebSearchEmpty,
  CommandBarWebSearchGroup,
} from './CommandBarWebSearch/CommandBarWebSearch'
import { openWorkspaceBrowser } from '../../../modules/workspace/lib/workspaceBrowser/workspaceBrowser'
import {
  listStudioPosts,
  requestOpenStudioPost,
} from '../../../modules/content/ui/ContentStudio/utils/openStudioPost/openStudioPost'
import {
  resolveTitleBarMenuActions,
  type TitleBarMenuIcon,
} from '../../../utils/host/titleBarMenuActions/titleBarMenuActions'
import {
  dispatchTitleBarMenuAction,
  useTitleBarMenuState,
} from '../../../utils/host/titleBarMenuBridge/titleBarMenuBridge'

const TITLE_BAR_MENU_ICONS: Record<TitleBarMenuIcon, typeof GlobeIcon> = {
  'panel-left': PanelLeftIcon,
  pin: PinIcon,
  'message-circle-more': MessageCircleMoreIcon,
  columns: Columns3Icon,
  smartphone: SmartphoneIcon,
  settings: SettingsIcon,
  'rotate-cw': RotateCwIcon,
}

export type WorkspaceTabPanelId =
  | 'main'
  | 'terminal'
  | 'files'
  | 'source-code'
  | 'npm-scripts'
  | 'handoffs'
  | 'settings'
  | 'content-studio'

type TabCommand = {
  actionId: KeyboardShortcutActionId
  panelId: WorkspaceTabPanelId
  label: string
  keywords: string[]
  icon: typeof GlobeIcon
}

export const WORKSPACE_TAB_COMMANDS: TabCommand[] = [
  {
    actionId: 'focus-tab-browser',
    panelId: 'main',
    label: 'Browser',
    keywords: ['preview', 'web', 'tab', 'focus'],
    icon: GlobeIcon,
  },
  {
    actionId: 'focus-tab-terminal',
    panelId: 'terminal',
    label: 'Terminal',
    keywords: ['shell', 'console', 'tab', 'focus'],
    icon: TerminalIcon,
  },
  {
    actionId: 'focus-tab-files',
    panelId: 'files',
    label: 'Files',
    keywords: ['explorer', 'tree', 'tab', 'focus'],
    icon: FolderIcon,
  },
  {
    actionId: 'focus-tab-source-code',
    panelId: 'source-code',
    label: 'Source Code',
    keywords: ['git', 'diff', 'changes', 'scm', 'tab', 'focus'],
    icon: CodeIcon,
  },
  {
    actionId: 'focus-tab-npm-scripts',
    panelId: 'npm-scripts',
    label: 'NPM Scripts',
    keywords: ['scripts', 'package', 'run', 'tab', 'focus'],
    icon: ListChecksIcon,
  },
  {
    actionId: 'focus-tab-handoffs',
    panelId: 'handoffs',
    label: 'Handoffs',
    keywords: ['manager', 'delegation', 'initiatives', 'implementation', 'tab', 'focus'],
    icon: ArrowRightLeftIcon,
  },
  {
    actionId: 'focus-tab-settings',
    panelId: 'settings',
    label: 'Project Settings',
    keywords: ['config', 'shortcuts', 'preferences', 'tab', 'focus'],
    icon: SettingsIcon,
  },
]

type CommandEntry = {
  id: string
  group: 'tabs' | 'posts' | 'agents' | 'actions'
  label: string
  value: string
  icon: typeof GlobeIcon
  shortcut: string | null
  onSelect: () => void
}

type AgentTypesResponse = {
  types: AgentType[]
}

/**
 * The title bar menu's actions, when the desktop host reports them; otherwise
 * only the agents sidebar toggle.
 */
function titleBarMenuCommands(props: {
  state: ReturnType<typeof useTitleBarMenuState>['state']
  shortcutFor: (actionId: KeyboardShortcutActionId) => string | null
  onToggleAgents: () => void
}): { commands: CommandEntry[] } {
  const commands: CommandEntry[] = props.state
    ? resolveTitleBarMenuActions({
        state: props.state,
        surface: 'command-palette',
      }).actions.map((item): CommandEntry => ({
        id: item.id,
        group: 'actions',
        label: item.label,
        value: `${item.label} ${item.keywords.join(' ')}`,
        icon: TITLE_BAR_MENU_ICONS[item.icon],
        shortcut: item.shortcutActionId ? props.shortcutFor(item.shortcutActionId) : null,
        onSelect: () => dispatchTitleBarMenuAction({ action: item.id }),
      }))
    : [
        {
          id: 'toggle-agents',
          group: 'actions',
          label: 'Toggle agents sidebar',
          value: 'Toggle agents sidebar',
          icon: PanelLeftIcon,
          shortcut: props.shortcutFor('toggle-agents'),
          onSelect: props.onToggleAgents,
        },
      ]
  return { commands }
}

/** The shortcuts, agent types, posts and recent commands the bar lists. */
function useCommandBarData(props: { open: boolean }) {
  // Shortcuts are project configuration, which only the Mac reads.
  const shortcuts = useHostCapability('projectConfig.read')
  const { data } = useSWR<KeyboardShortcutsResponse>(
    shortcuts ? KEYBOARD_SHORTCUTS_PATH : null,
    (path: string) => apiGet({ path, schema: keyboardShortcutsResponseSchema }),
  )
  const { data: agentTypesData, mutate: mutateAgentTypes } = useSWR<AgentTypesResponse>(
    '/api/agent-types',
    (path: string) => apiGet<AgentTypesResponse>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const { data: studioPostsData, mutate: mutateStudioPosts } = useSWR(
    props.open ? 'command-bar:studio-posts' : null,
    () => listStudioPosts(),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  )
  const bindings = resolveKeyboardShortcuts({ overrides: data?.shortcuts })
  const [recents, setRecents] = useState<string[]>([])

  // Re-read on open: the project scope, agent types, or posts can change while the bar is mounted.
  useEffect(() => {
    if (!props.open) return
    setRecents(readCommandBarRecents())
    void mutateAgentTypes()
    void mutateStudioPosts()
  }, [mutateAgentTypes, mutateStudioPosts, props.open])

  return {
    bindings,
    agentTypes: agentTypesData?.types ?? [],
    studioPosts: studioPostsData?.posts ?? [],
    recents,
    setRecents,
  }
}

/** The bar's groups in order, recent commands first and listed only there. */
function commandGroups(props: { commands: CommandEntry[]; recents: string[] }) {
  const { commands, recents } = props
  const byId = new Map(commands.map((command) => [command.id, command]))
  const recentCommands = recents
    .map((id) => byId.get(id))
    .filter((command): command is CommandEntry => Boolean(command))
  const recentIds = new Set(recentCommands.map((command) => command.id))
  // Recent commands are listed once, at the top, so cmdk values stay unique.
  const tabCommands = commands.filter(
    (command) => command.group === 'tabs' && !recentIds.has(command.id),
  )
  const postCommands = commands.filter(
    (command) => command.group === 'posts' && !recentIds.has(command.id),
  )
  const agentCommands = commands.filter(
    (command) => command.group === 'agents' && !recentIds.has(command.id),
  )
  const actionCommands = commands.filter(
    (command) => command.group === 'actions' && !recentIds.has(command.id),
  )
  const groups = [
    { heading: 'Recent', items: recentCommands },
    { heading: 'Focus tab', items: tabCommands },
    { heading: 'Posts', items: postCommands },
    { heading: 'New agent', items: agentCommands },
    { heading: 'Actions', items: actionCommands },
  ].filter((group) => group.items.length > 0)
  return { groups }
}

export function CommandBar(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onFocusTab: (panelId: WorkspaceTabPanelId) => void
  onToggleAgents: () => void
  onNewFeature: () => void
  onCreateAgent: (props: { typeId: string }) => void
  onProjectHome: () => void
  onRefresh: () => void
  openBrowser?: (props: { url: string }) => { handled: boolean }
}) {
  const { bindings, agentTypes, studioPosts, recents, setRecents } = useCommandBarData({
    open: props.open,
  })
  const mac = isMacPlatform()

  const shortcutFor = (actionId: KeyboardShortcutActionId): string | null => {
    const binding = bindings[actionId]
    if (!binding) return null
    return formatShortcut({ binding, mac })
  }

  const { commands: agentTypeCommands } = buildAgentTypeCommands({
    types: agentTypes,
  })
  const { state: titleBarMenuState } = useTitleBarMenuState()
  const { commands: titleBarCommands } = titleBarMenuCommands({
    state: titleBarMenuState,
    shortcutFor,
    onToggleAgents: props.onToggleAgents,
  })

  const commands: CommandEntry[] = [
    ...WORKSPACE_TAB_COMMANDS.map((item): CommandEntry => ({
      id: item.actionId,
      group: 'tabs',
      label: item.label,
      value: `${item.label} ${item.keywords.join(' ')}`,
      icon: item.icon,
      shortcut: shortcutFor(item.actionId),
      onSelect: () => props.onFocusTab(item.panelId),
    })),
    {
      id: 'content-studio',
      group: 'tabs',
      label: 'Content Studio',
      value: 'Content Studio posts writing context',
      icon: PenLineIcon,
      shortcut: null,
      onSelect: () => props.onFocusTab('content-studio'),
    },
    ...studioPosts.map((post): CommandEntry => ({
      id: `post:${post.projectId}:${post.id}`,
      group: 'posts',
      label: post.title,
      value: `${post.title} ${post.status ?? ''} post content studio ${post.id}`,
      icon: FileTextIcon,
      shortcut: post.status,
      onSelect: () => {
        requestOpenStudioPost({ projectId: post.projectId, id: post.id })
        props.onFocusTab('content-studio')
      },
    })),
    ...agentTypeCommands.map((item): CommandEntry => ({
      id: item.id,
      group: 'agents',
      label: item.label,
      value: item.value,
      icon: item.isFeatureAgent ? LayersIcon : BotIcon,
      shortcut: item.isFeatureAgent ? shortcutFor('new-feature') : null,
      onSelect: item.isFeatureAgent
        ? props.onNewFeature
        : () => props.onCreateAgent({ typeId: item.typeId }),
    })),
    ...titleBarCommands,
    {
      id: 'refresh',
      group: 'actions',
      label: 'Refresh data',
      value: 'Refresh data',
      icon: RefreshCwIcon,
      shortcut: shortcutFor('refresh'),
      onSelect: props.onRefresh,
    },
    {
      id: 'project-home',
      group: 'actions',
      label: 'Project home',
      value: 'Project home',
      icon: HomeIcon,
      shortcut: shortcutFor('project-home'),
      onSelect: props.onProjectHome,
    },
  ]

  const run = (command: CommandEntry): void => {
    setRecents(recordCommandBarRecent({ commandId: command.id }))
    props.onOpenChange(false)
    command.onSelect()
  }

  const runWebSearch = (input: { query: string }): void => {
    const { url } = buildWebSearchUrl({ query: input.query })
    if (!url) return
    props.onOpenChange(false)
    const openBrowser = props.openBrowser ?? openWorkspaceBrowser
    if (!openBrowser({ url }).handled) {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  }

  const renderItem = (command: CommandEntry) => {
    const Icon = command.icon
    return (
      <CommandItem key={command.id} value={command.value} onSelect={() => run(command)}>
        <Icon aria-hidden='true' />
        <span>{command.label}</span>
        {command.shortcut ? <CommandShortcut>{command.shortcut}</CommandShortcut> : null}
      </CommandItem>
    )
  }

  const { groups } = commandGroups({ commands, recents })

  return (
    <CommandDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title='Command bar'
      description='Focus a workspace tab, open a post, or run a command.'
    >
      <Command loop filter={commandBarFilter}>
        <CommandBarSearchInput />
        <CommandList>
          <CommandBarWebSearchEmpty />
          {groups.map((group, index) => (
            <Fragment key={group.heading}>
              {index > 0 ? <CommandSeparator /> : null}
              <CommandGroup heading={group.heading}>
                {group.items.map(renderItem)}
              </CommandGroup>
            </Fragment>
          ))}
          <CommandBarWebSearchGroup onSearchWeb={runWebSearch} />
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
