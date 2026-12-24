import { AtSignIcon, CommandIcon, DollarSignIcon } from 'lucide-react'
import { apiGet } from '../../../../../utils/api/api/api'
import type { ComposerCommand } from '../ComposerInput'

export type TriggerKind = 'file' | 'skill' | 'command'
export type ComposerTrigger = {
  kind: TriggerKind
  query: string
  start: number
  end: number
}
export type ComposerMenuItem =
  | {
      kind: 'file'
      key: string
      path: string
      label: string
      description: string
    }
  | {
      kind: 'skill'
      key: string
      name: string
      label: string
      description: string
    }
  | {
      kind: 'command'
      key: string
      command: ComposerCommand
      label: string
      description: string
    }

const commands: {
  command: ComposerCommand
  label: string
  description: string
}[] = [
  {
    command: 'model',
    label: '/model',
    description: 'Open the model and effort picker',
  },
  {
    command: 'source-control',
    label: '/source-control',
    description: 'Review, commit, and push changes',
  },
  {
    command: 'new-agent',
    label: '/new-agent',
    description: 'Start another agent for this feature',
  },
  {
    command: 'attach',
    label: '/attach',
    description: 'Attach files or an image',
  },
  { command: 'clear', label: '/clear', description: 'Clear the current draft' },
  {
    command: 'feature',
    label: '/feature',
    description: 'Open this feature page',
  },
  {
    command: 'review',
    label: '/review',
    description: 'Template: review the current changes',
  },
  {
    command: 'plan',
    label: '/plan',
    description: 'Template: break work into a plan',
  },
  {
    command: 'summarize',
    label: '/summarize',
    description: 'Template: summarize state and next steps',
  },
  {
    command: 'settings',
    label: '/settings',
    description: 'Open AI provider settings',
  },
]

export const triggerFor = (value: string, caret: number): ComposerTrigger | null => {
  const before = value.slice(0, caret)
  const match = /(^|\s)([@$/])([^\s]*)$/.exec(before)
  if (!match) return null
  const prefix = match[2]
  const kind: TriggerKind = prefix === '@' ? 'file' : prefix === '$' ? 'skill' : 'command'
  return {
    kind,
    query: match[3] ?? '',
    start: caret - match[0].length + match[1].length,
    end: caret,
  }
}

/** True while focus sits in an open overlay or another editable field. */
export const focusIsHeldElsewhere = (props: {
  input: HTMLTextAreaElement | null
}): boolean => {
  if (typeof document === 'undefined') return false
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return false
  if (active === props.input) return false
  if (
    active.closest(
      '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]',
    )
  )
    return true
  return (
    active.isContentEditable ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    (active instanceof HTMLInputElement &&
      !['button', 'checkbox', 'radio', 'submit', 'reset'].includes(active.type))
  )
}

export const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
export const fileDirectory = (path: string): string =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

/** The commands matching the query, limited to the ones this composer offers. */
export function commandMenuItems(props: {
  query: string
  availableCommands?: ComposerCommand[]
}): ComposerMenuItem[] {
  const needle = props.query.toLowerCase()
  return commands
    .filter(
      (item) =>
        (!props.availableCommands || props.availableCommands.includes(item.command)) &&
        (!needle || item.label.toLowerCase().includes(needle)),
    )
    .map((item) => ({
      kind: 'command',
      key: `command:${item.command}`,
      ...item,
    }))
}

/** Workspace files for an @ trigger; skills for $ and / triggers. */
export function fetchMenuItems(props: {
  trigger: ComposerTrigger
}): Promise<ComposerMenuItem[]> {
  const { trigger } = props
  if (trigger.kind === 'file')
    return apiGet<{ files: { path: string }[] }>({
      path: `/api/composer/files?q=${encodeURIComponent(trigger.query)}`,
    }).then((result) =>
      result.files.map((file): ComposerMenuItem => ({
        kind: 'file',
        key: `file:${file.path}`,
        path: file.path,
        label: fileName(file.path),
        description: fileDirectory(file.path),
      })),
    )
  return apiGet<{ skills: { name: string; description: string }[] }>({
    path: '/api/composer/skills',
  }).then((result) =>
    result.skills
      .filter(
        (skill) =>
          !trigger.query ||
          `${skill.name} ${skill.description}`
            .toLowerCase()
            .includes(trigger.query.toLowerCase()),
      )
      .map((skill): ComposerMenuItem => ({
        kind: 'skill',
        key: `skill:${skill.name}`,
        name: skill.name,
        label: skill.name,
        description: skill.description,
      })),
  )
}

export function menuHeader(props: { kind: TriggerKind | undefined }) {
  const kind = props.kind
  if (kind === 'file')
    return {
      icon: AtSignIcon,
      label: 'Files',
      hint: 'Mention a workspace file',
    }
  if (kind === 'skill')
    return {
      icon: DollarSignIcon,
      label: 'Skills',
      hint: 'Invoke a workspace skill',
    }
  if (kind === 'command')
    return {
      icon: CommandIcon,
      label: 'Commands',
      hint: 'Run a command or invoke a skill',
    }
  return null
}
