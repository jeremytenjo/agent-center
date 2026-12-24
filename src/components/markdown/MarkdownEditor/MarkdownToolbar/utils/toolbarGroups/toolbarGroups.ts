import {
  BoldIcon,
  CodeIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListChecksIcon,
  ListIcon,
  ListOrderedIcon,
  QuoteIcon,
  Redo2Icon,
  SquareCodeIcon,
  StrikethroughIcon,
  TableIcon,
  Undo2Icon,
  type LucideIcon,
} from 'lucide-react'
import type { ChainedCommands, Editor } from '@tiptap/react'

export type ToolProps = {
  label: string
  icon: LucideIcon
  active?: boolean
  disabled?: boolean
  onClick: () => void
}

export type ToolbarState = Record<
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock'
  | 'link'
  | 'table'
  | 'canUndo'
  | 'canRedo',
  boolean
>

type ToolGroupProps = {
  editor: Editor
  state: ToolbarState
  chain: () => ChainedCommands
  linkOpen: boolean
  accept: string
  onToggleLink: () => void
  onPickImages?: () => void
}

/** Inline marks. */
function formatTools(props: ToolGroupProps): ToolProps[] {
  const { state, chain } = props
  return [
    {
      label: 'Bold',
      icon: BoldIcon,
      active: state.bold,
      onClick: () => chain().toggleBold().run(),
    },
    {
      label: 'Italic',
      icon: ItalicIcon,
      active: state.italic,
      onClick: () => chain().toggleItalic().run(),
    },
    {
      label: 'Strikethrough',
      icon: StrikethroughIcon,
      active: state.strike,
      onClick: () => chain().toggleStrike().run(),
    },
    {
      label: 'Inline code',
      icon: CodeIcon,
      active: state.code,
      onClick: () => chain().toggleCode().run(),
    },
  ]
}

/** Headings. */
function headingTools(props: ToolGroupProps): ToolProps[] {
  const { state, chain } = props
  return [
    {
      label: 'Heading 1',
      icon: Heading1Icon,
      active: state.h1,
      onClick: () => chain().toggleHeading({ level: 1 }).run(),
    },
    {
      label: 'Heading 2',
      icon: Heading2Icon,
      active: state.h2,
      onClick: () => chain().toggleHeading({ level: 2 }).run(),
    },
    {
      label: 'Heading 3',
      icon: Heading3Icon,
      active: state.h3,
      onClick: () => chain().toggleHeading({ level: 3 }).run(),
    },
  ]
}

/** Lists, quotes and code blocks. */
function blockTools(props: ToolGroupProps): ToolProps[] {
  const { state, chain } = props
  return [
    {
      label: 'Bulleted list',
      icon: ListIcon,
      active: state.bulletList,
      onClick: () => chain().toggleBulletList().run(),
    },
    {
      label: 'Numbered list',
      icon: ListOrderedIcon,
      active: state.orderedList,
      onClick: () => chain().toggleOrderedList().run(),
    },
    {
      label: 'Task list',
      icon: ListChecksIcon,
      active: state.taskList,
      onClick: () => chain().toggleTaskList().run(),
    },
    {
      label: 'Quote',
      icon: QuoteIcon,
      active: state.blockquote,
      onClick: () => chain().toggleBlockquote().run(),
    },
    {
      label: 'Code block',
      icon: SquareCodeIcon,
      active: state.codeBlock,
      onClick: () => chain().toggleCodeBlock().run(),
    },
  ]
}

/** Links, media and tables. */
function insertTools(props: ToolGroupProps): ToolProps[] {
  const { state, chain } = props
  return [
    {
      label: state.link ? 'Edit link' : 'Add link',
      icon: LinkIcon,
      active: state.link || props.linkOpen,
      onClick: props.onToggleLink,
    },
    ...(props.onPickImages
      ? [
          {
            label: props.accept.includes('video/') ? 'Insert media' : 'Insert image',
            icon: ImageIcon,
            onClick: () => props.onPickImages?.(),
          },
        ]
      : []),
    {
      label: 'Insert table',
      icon: TableIcon,
      active: state.table,
      disabled: state.table,
      onClick: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
  ]
}

/** Undo and redo. */
function historyTools(props: ToolGroupProps): ToolProps[] {
  const { state, chain } = props
  return [
    {
      label: 'Undo',
      icon: Undo2Icon,
      disabled: !state.canUndo,
      onClick: () => chain().undo().run(),
    },
    {
      label: 'Redo',
      icon: Redo2Icon,
      disabled: !state.canRedo,
      onClick: () => chain().redo().run(),
    },
  ]
}

/** The toolbar's tool groups, in order. */
export function toolbarGroups(props: ToolGroupProps): ToolProps[][] {
  return [
    formatTools(props),
    headingTools(props),
    blockTools(props),
    insertTools(props),
    historyTools(props),
  ]
}
