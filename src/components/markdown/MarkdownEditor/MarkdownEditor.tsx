import { useEffect, useMemo, useRef, useState } from 'react'
import {
  EditorContent,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
  type Editor,
} from '@tiptap/react'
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

import { Button } from '@agent-center/components/ui/button'
import { Input } from '@agent-center/components/ui/input'
import { Separator } from '@agent-center/components/ui/separator'
import { cn } from 'cn'
import { markdownExtensions } from './utils/markdownExtensions'
import { markdownDocumentClass } from '@agent-center/utils/lib/markdownDocumentClass/markdownDocumentClass'
import {
  defaultSlashCommands,
  type SlashCommand,
} from './utils/slashCommands/slashCommands'
import { FencedBlockContext, FencedBlockView } from './FencedBlockView/FencedBlockView'
import type { FencedBlockRenderers } from '../MarkdownView/MarkdownView'
import {
  DEFAULT_ACCEPTED_MEDIA_TYPES,
  matchesAcceptedMedia,
} from './utils/markdownMediaKind/markdownMediaKind'
import {
  MarkdownMediaContext,
  MarkdownMediaView,
} from './MarkdownMediaView/MarkdownMediaView'

export type MarkdownImageUpload = (props: {
  file: File
}) => Promise<{ src: string } | null>

const mediaNodeView = ReactNodeViewRenderer(MarkdownMediaView)
const codeBlockNodeView = ReactNodeViewRenderer(FencedBlockView)

/** Editor-only additions to the shared document styles. */
const documentClass = cn(
  markdownDocumentClass,
  'min-h-full px-3 py-2 outline-none',
  '[&_img.ProseMirror-selectednode]:ring-2 [&_img.ProseMirror-selectednode]:ring-ring',
  '[&_p.is-editor-empty:first-child]:before:pointer-events-none [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-muted-foreground [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]',
)

/**
 * A rich text editor whose value is Markdown. It only offers formatting that
 * Markdown can store, so what you see is what the file keeps.
 */
export function MarkdownEditor(props: {
  value: string
  onChange: (markdown: string) => void
  ariaLabel: string
  placeholder?: string
  disabled?: boolean
  className?: string
  onBlur?: () => void
  /** Maps a Markdown media path to a URL the browser can load. */
  resolveImageUrl?: (src: string) => string | undefined
  /** Stores a pasted, dropped, or picked media file and returns its Markdown path. */
  uploadImage?: MarkdownImageUpload
  /** Comma-separated MIME types accepted for paste, drop, and picker uploads. */
  acceptedMediaTypes?: string
  onUploadError?: (message: string) => void
  /** Extra `/` menu commands after the built-in blocks, such as a chart. */
  slashCommands?: SlashCommand[]
  /** Fenced block languages drawn as something other than code. */
  fencedBlocks?: FencedBlockRenderers
}) {
  // The last Markdown this editor emitted, so a parent echo does not reset the cursor.
  const emitted = useRef(props.value)
  const callbacks = useRef(props)
  callbacks.current = props
  const [uploading, setUploading] = useState(false)
  const accept = props.acceptedMediaTypes ?? DEFAULT_ACCEPTED_MEDIA_TYPES
  const fileInput = useRef<HTMLInputElement>(null)

  const insertMedia = (editor: Editor, files: File[], position?: number): boolean => {
    const mediaFiles = files.filter(
      (file) => matchesAcceptedMedia({ file, accept }).accepted,
    )
    if (!mediaFiles.length) return false
    const upload = callbacks.current.uploadImage
    if (!upload) {
      callbacks.current.onUploadError?.('Media uploads are not supported here.')
      return true
    }
    setUploading(true)
    void mediaFiles
      .reduce<Promise<void>>(
        (previous, file) =>
          previous.then(async () => {
            const result = await upload({ file })
            if (!result) return
            const chain = editor.chain().focus()
            ;(position === undefined ? chain : chain.setTextSelection(position))
              .setImage({ src: result.src, alt: file.name.replace(/\.[^.]+$/, '') })
              .run()
          }),
        Promise.resolve(),
      )
      .catch((error: unknown) =>
        callbacks.current.onUploadError?.(
          error instanceof Error ? error.message : 'Could not upload the media file.',
        ),
      )
      .finally(() => setUploading(false))
    return true
  }

  const editor = useEditor({
    extensions: markdownExtensions({
      placeholder: props.placeholder,
      resolveImageUrl: (src) => callbacks.current.resolveImageUrl?.(src),
      mediaNodeView,
      codeBlockNodeView,
      slashCommands: () => [
        ...defaultSlashCommands({
          onPickImages: callbacks.current.uploadImage
            ? () => fileInput.current?.click()
            : undefined,
        }).commands,
        ...(callbacks.current.slashCommands ?? []),
      ],
    }).extensions,
    content: props.value,
    contentType: 'markdown',
    editable: !props.disabled,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: documentClass,
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': props.ariaLabel,
      },
      handlePaste: (view, event) => {
        const files = [...(event.clipboardData?.files ?? [])]
        return files.length > 0 && editorRef.current
          ? insertMedia(editorRef.current, files)
          : false
      },
      handleDrop: (view, event) => {
        const files = [...(event.dataTransfer?.files ?? [])]
        if (!files.length || !editorRef.current) return false
        const position = view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        })?.pos
        const handled = insertMedia(editorRef.current, files, position)
        if (handled) event.preventDefault()
        return handled
      },
    },
    onUpdate: ({ editor }) => {
      const markdown = editor.getMarkdown()
      emitted.current = markdown
      callbacks.current.onChange(markdown)
    },
    onBlur: () => callbacks.current.onBlur?.(),
  })
  const editorRef = useRef<Editor | null>(null)
  editorRef.current = editor

  // Replace the document only when the value changed outside this editor.
  useEffect(() => {
    if (!editor || props.value === emitted.current) return
    emitted.current = props.value
    editor.commands.setContent(props.value, {
      contentType: 'markdown',
      emitUpdate: false,
    })
  }, [editor, props.value])

  useEffect(() => {
    editor?.setEditable(!props.disabled)
  }, [editor, props.disabled])

  const mediaContext = useMemo(
    () => ({ resolveImageUrl: props.resolveImageUrl }),
    [props.resolveImageUrl],
  )

  return (
    <FencedBlockContext.Provider value={props.fencedBlocks}>
      <MarkdownMediaContext.Provider value={mediaContext}>
        <div
          className={cn(
            'flex min-h-0 flex-col overflow-hidden rounded-xl border bg-muted/40',
            props.disabled && 'opacity-50',
            props.className,
          )}
        >
          {editor && (
            <MarkdownToolbar
              editor={editor}
              disabled={Boolean(props.disabled) || uploading}
              accept={accept}
              onPickImages={
                props.uploadImage ? () => fileInput.current?.click() : undefined
              }
            />
          )}
          <input
            ref={fileInput}
            type='file'
            accept={accept}
            multiple
            hidden
            onChange={(event) => {
              const files = [...(event.target.files ?? [])]
              event.target.value = ''
              if (files.length && editor) insertMedia(editor, files)
            }}
          />
          <EditorContent
            editor={editor}
            className='min-h-0 flex-1 overflow-auto'
            aria-busy={uploading}
          />
        </div>
      </MarkdownMediaContext.Provider>
    </FencedBlockContext.Provider>
  )
}

function MarkdownToolbar(props: {
  editor: Editor
  disabled: boolean
  accept: string
  onPickImages?: () => void
}) {
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const state = useEditorState({
    editor: props.editor,
    selector: ({ editor }) => ({
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
      h1: editor.isActive('heading', { level: 1 }),
      h2: editor.isActive('heading', { level: 2 }),
      h3: editor.isActive('heading', { level: 3 }),
      bulletList: editor.isActive('bulletList'),
      orderedList: editor.isActive('orderedList'),
      taskList: editor.isActive('taskList'),
      blockquote: editor.isActive('blockquote'),
      codeBlock: editor.isActive('codeBlock'),
      link: editor.isActive('link'),
      table: editor.isActive('table'),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  })
  const chain = () => props.editor.chain().focus()

  const applyLink = () => {
    const href = linkUrl.trim()
    if (href) chain().extendMarkRange('link').setLink({ href }).run()
    else chain().extendMarkRange('link').unsetLink().run()
    setLinkOpen(false)
    setLinkUrl('')
  }

  const groups: ToolProps[][] = [
    [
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
    ],
    [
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
    ],
    [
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
    ],
    [
      {
        label: state.link ? 'Edit link' : 'Add link',
        icon: LinkIcon,
        active: state.link || linkOpen,
        onClick: () => {
          setLinkUrl(props.editor.getAttributes('link').href ?? '')
          setLinkOpen((open) => !open)
        },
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
        onClick: () =>
          chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      },
    ],
    [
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
    ],
  ]

  return (
    <div className='flex flex-col border-b'>
      <div
        role='toolbar'
        aria-label='Formatting'
        className='flex flex-wrap items-center gap-0.5 px-1.5 py-1'
      >
        {groups.map((group, index) => (
          <div key={group[0]!.label} className='flex items-center gap-0.5'>
            {index > 0 && <Separator orientation='vertical' className='mx-0.5 h-4' />}
            {group.map((item) => (
              <ToolButton
                key={item.label}
                {...item}
                disabled={props.disabled || item.disabled}
              />
            ))}
          </div>
        ))}
      </div>
      {linkOpen && (
        <form
          className='flex items-center gap-2 px-2 pb-2'
          onSubmit={(event) => {
            event.preventDefault()
            applyLink()
          }}
        >
          <Input
            autoFocus
            type='url'
            aria-label='Link URL'
            placeholder='https://example.com (leave empty to remove)'
            value={linkUrl}
            onChange={(event) => setLinkUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setLinkOpen(false)
            }}
            className='h-7 text-xs'
          />
          <Button type='submit' size='sm' variant='secondary'>
            Apply
          </Button>
        </form>
      )}
    </div>
  )
}

type ToolProps = {
  label: string
  icon: LucideIcon
  active?: boolean
  disabled?: boolean
  onClick: () => void
}

function ToolButton(props: ToolProps) {
  return (
    <Button
      type='button'
      size='icon-sm'
      variant={props.active ? 'secondary' : 'ghost'}
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.active}
      disabled={props.disabled}
      // Keep the editor selection while clicking a tool.
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onClick}
    >
      <props.icon aria-hidden='true' className='size-3.5' />
    </Button>
  )
}
