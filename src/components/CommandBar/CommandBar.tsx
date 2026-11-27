import useSWR from 'swr'
import {
  CodeIcon,
  FolderIcon,
  GlobeIcon,
  HomeIcon,
  ListChecksIcon,
  PanelLeftIcon,
  PlusIcon,
  RefreshCwIcon,
  SettingsIcon,
  TerminalIcon,
} from 'lucide-react'

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '../ui/command'
import {
  KEYBOARD_SHORTCUTS_PATH,
  formatShortcut,
  isMacPlatform,
  resolveKeyboardShortcuts,
} from '../../lib/keyboardShortcuts/keyboardShortcuts'
import type {
  KeyboardShortcutActionId,
  KeyboardShortcutsResponse,
} from '../../schemas/keyboardShortcut.schema'
import { apiGet } from '../../utils/api'

export type WorkspaceTabPanelId =
  | 'main'
  | 'terminal'
  | 'files'
  | 'source-code'
  | 'npm-scripts'
  | 'settings'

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
    actionId: 'focus-tab-settings',
    panelId: 'settings',
    label: 'Project Settings',
    keywords: ['config', 'shortcuts', 'preferences', 'tab', 'focus'],
    icon: SettingsIcon,
  },
]

export function CommandBar(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onFocusTab: (panelId: WorkspaceTabPanelId) => void
  onToggleAgents: () => void
  onNewFeature: () => void
  onProjectHome: () => void
  onRefresh: () => void
}) {
  const { data } = useSWR<KeyboardShortcutsResponse>(
    KEYBOARD_SHORTCUTS_PATH,
    (path: string) => apiGet<KeyboardShortcutsResponse>({ path }),
  )
  const bindings = resolveKeyboardShortcuts({ overrides: data?.shortcuts })
  const mac = isMacPlatform()

  const shortcutFor = (actionId: KeyboardShortcutActionId): string | null => {
    const binding = bindings[actionId]
    if (!binding) return null
    return formatShortcut({ binding, mac })
  }

  const run = (callback: () => void): void => {
    props.onOpenChange(false)
    callback()
  }

  return (
    <CommandDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title='Command bar'
      description='Focus a workspace tab or run a command.'
    >
      <Command>
        <CommandInput placeholder='Type a command or focus a tab…' />
        <CommandList>
          <CommandEmpty>No matching commands.</CommandEmpty>
          <CommandGroup heading='Focus tab'>
            {WORKSPACE_TAB_COMMANDS.map((item) => {
              const Icon = item.icon
              const shortcut = shortcutFor(item.actionId)
              return (
                <CommandItem
                  key={item.actionId}
                  value={`${item.label} ${item.keywords.join(' ')}`}
                  onSelect={() => run(() => props.onFocusTab(item.panelId))}
                >
                  <Icon aria-hidden='true' />
                  <span>{item.label}</span>
                  {shortcut ? <CommandShortcut>{shortcut}</CommandShortcut> : null}
                </CommandItem>
              )
            })}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading='Actions'>
            <CommandItem
              value='Toggle agents sidebar'
              onSelect={() => run(props.onToggleAgents)}
            >
              <PanelLeftIcon aria-hidden='true' />
              <span>Toggle agents sidebar</span>
              {shortcutFor('toggle-agents') ? (
                <CommandShortcut>{shortcutFor('toggle-agents')}</CommandShortcut>
              ) : null}
            </CommandItem>
            <CommandItem value='New feature' onSelect={() => run(props.onNewFeature)}>
              <PlusIcon aria-hidden='true' />
              <span>New feature</span>
              {shortcutFor('new-feature') ? (
                <CommandShortcut>{shortcutFor('new-feature')}</CommandShortcut>
              ) : null}
            </CommandItem>
            <CommandItem value='Refresh data' onSelect={() => run(props.onRefresh)}>
              <RefreshCwIcon aria-hidden='true' />
              <span>Refresh data</span>
              {shortcutFor('refresh') ? (
                <CommandShortcut>{shortcutFor('refresh')}</CommandShortcut>
              ) : null}
            </CommandItem>
            <CommandItem value='Project home' onSelect={() => run(props.onProjectHome)}>
              <HomeIcon aria-hidden='true' />
              <span>Project home</span>
              {shortcutFor('project-home') ? (
                <CommandShortcut>{shortcutFor('project-home')}</CommandShortcut>
              ) : null}
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
