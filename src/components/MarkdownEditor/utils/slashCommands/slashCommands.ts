import { Extension, type Editor, type Range } from '@tiptap/core'
import { ReactRenderer } from '@tiptap/react'
import Suggestion from '@tiptap/suggestion'
import {
  CodeIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ImageIcon,
  ListChecksIcon,
  ListIcon,
  ListOrderedIcon,
  MinusIcon,
  QuoteIcon,
  TableIcon,
  TextIcon,
  type LucideIcon,
} from 'lucide-react'

import { SlashMenu, type SlashMenuHandle } from '../../SlashMenu/SlashMenu'

/** One entry of the `/` menu. Pages add their own, such as a chart or a page link. */
export type SlashCommand = {
  id: string
  label: string
  description?: string
  icon: LucideIcon
  keywords?: string[]
  run: (props: { editor: Editor; range: Range }) => void
}

/** The block commands every Markdown editor offers. */
export function defaultSlashCommands(props: { onPickImages?: () => void }): {
  commands: SlashCommand[]
} {
  const block =
    (run: (editor: Editor) => void) => (input: { editor: Editor; range: Range }) => {
      input.editor.chain().focus().deleteRange(input.range).run()
      run(input.editor)
    }
  return {
    commands: [
      {
        id: 'text',
        label: 'Text',
        icon: TextIcon,
        keywords: ['paragraph'],
        run: block((editor) => editor.chain().focus().setParagraph().run()),
      },
      {
        id: 'heading-1',
        label: 'Heading 1',
        icon: Heading1Icon,
        keywords: ['h1', 'title'],
        run: block((editor) => editor.chain().focus().setHeading({ level: 1 }).run()),
      },
      {
        id: 'heading-2',
        label: 'Heading 2',
        icon: Heading2Icon,
        keywords: ['h2'],
        run: block((editor) => editor.chain().focus().setHeading({ level: 2 }).run()),
      },
      {
        id: 'heading-3',
        label: 'Heading 3',
        icon: Heading3Icon,
        keywords: ['h3'],
        run: block((editor) => editor.chain().focus().setHeading({ level: 3 }).run()),
      },
      {
        id: 'bulleted-list',
        label: 'Bulleted list',
        icon: ListIcon,
        keywords: ['ul', 'bullet'],
        run: block((editor) => editor.chain().focus().toggleBulletList().run()),
      },
      {
        id: 'numbered-list',
        label: 'Numbered list',
        icon: ListOrderedIcon,
        keywords: ['ol', 'ordered'],
        run: block((editor) => editor.chain().focus().toggleOrderedList().run()),
      },
      {
        id: 'task-list',
        label: 'Task list',
        icon: ListChecksIcon,
        keywords: ['todo', 'checkbox'],
        run: block((editor) => editor.chain().focus().toggleTaskList().run()),
      },
      {
        id: 'quote',
        label: 'Quote',
        icon: QuoteIcon,
        keywords: ['blockquote'],
        run: block((editor) => editor.chain().focus().toggleBlockquote().run()),
      },
      {
        id: 'code-block',
        label: 'Code block',
        icon: CodeIcon,
        keywords: ['pre', 'snippet'],
        run: block((editor) => editor.chain().focus().toggleCodeBlock().run()),
      },
      {
        id: 'table',
        label: 'Table',
        icon: TableIcon,
        run: block((editor) =>
          editor
            .chain()
            .focus()
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run(),
        ),
      },
      {
        id: 'divider',
        label: 'Divider',
        icon: MinusIcon,
        keywords: ['hr', 'rule', 'separator'],
        run: block((editor) => editor.chain().focus().setHorizontalRule().run()),
      },
      ...(props.onPickImages
        ? [
            {
              id: 'image',
              label: 'Image',
              icon: ImageIcon,
              keywords: ['picture', 'media', 'upload'],
              run: block(() => props.onPickImages?.()),
            },
          ]
        : []),
    ],
  }
}

/** Keeps the commands whose label, id or keywords contain the typed query. */
export function filterSlashCommands(props: { commands: SlashCommand[]; query: string }): {
  commands: SlashCommand[]
} {
  const query = props.query.trim().toLowerCase()
  if (!query) return { commands: props.commands }
  return {
    commands: props.commands.filter((command) =>
      [command.label, command.id, ...(command.keywords ?? [])].some((text) =>
        text.toLowerCase().includes(query),
      ),
    ),
  }
}

/**
 * The `/` menu: typing `/` at the start of a word lists block commands, and
 * Enter or a click runs one. Commands are read on every keystroke, so a page
 * can change them without rebuilding the editor.
 */
export function slashCommandsExtension(props: { commands: () => SlashCommand[] }) {
  return Extension.create({
    name: 'slashCommands',
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashCommand, SlashCommand>({
          editor: this.editor,
          char: '/',
          allowedPrefixes: [' '],
          items: ({ query }) =>
            filterSlashCommands({ commands: props.commands(), query }).commands.slice(
              0,
              20,
            ),
          command: ({ editor, range, props: command }) => command.run({ editor, range }),
          // The menu is not for code: `/` there is just a character.
          allow: ({ editor }) =>
            !editor.isActive('codeBlock') && !editor.isActive('code'),
          render: () => {
            let renderer: ReactRenderer<SlashMenuHandle> | null = null
            let unmount: (() => void) | null = null
            return {
              onStart: (suggestion) => {
                renderer = new ReactRenderer(SlashMenu, {
                  editor: suggestion.editor,
                  props: { items: suggestion.items, command: suggestion.command },
                })
                unmount = suggestion.mount(renderer.element as HTMLElement)
              },
              onUpdate: (suggestion) =>
                renderer?.updateProps({
                  items: suggestion.items,
                  command: suggestion.command,
                }),
              onKeyDown: (suggestion) =>
                renderer?.ref?.onKeyDown(suggestion.event) ?? false,
              onExit: () => {
                unmount?.()
                unmount = null
                renderer?.destroy()
                renderer = null
              },
            }
          },
        }),
      ]
    },
  })
}
