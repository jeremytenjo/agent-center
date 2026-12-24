import { useEffect, useMemo, useRef } from 'react'
import {
  EditorContent,
  ReactNodeViewRenderer,
  useEditor,
  type Editor,
} from '@tiptap/react'
import { cn } from 'cn'
import { markdownExtensions } from './utils/markdownExtensions'
import { MarkdownToolbar } from './MarkdownToolbar/MarkdownToolbar'
import { useMediaInsert } from './useMediaInsert/useMediaInsert'
import { markdownDocumentClass } from '../../../utils/lib/markdownDocumentClass/markdownDocumentClass'
import {
  defaultSlashCommands,
  type SlashCommand,
} from './utils/slashCommands/slashCommands'
import { FencedBlockContext, FencedBlockView } from './FencedBlockView/FencedBlockView'
import type { FencedBlockRenderers } from '../MarkdownView/MarkdownView'
import { DEFAULT_ACCEPTED_MEDIA_TYPES } from './utils/markdownMediaKind/markdownMediaKind'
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
  const accept = props.acceptedMediaTypes ?? DEFAULT_ACCEPTED_MEDIA_TYPES
  const fileInput = useRef<HTMLInputElement>(null)

  const { uploading, insertMedia } = useMediaInsert({ accept, callbacks })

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
