import type { Extensions, NodeViewRenderer } from '@tiptap/core'
import CodeBlock from '@tiptap/extension-code-block'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'

import { markdownMediaKind } from './markdownMediaKind/markdownMediaKind'
import { slashCommandsExtension, type SlashCommand } from './slashCommands/slashCommands'

/**
 * Media nodes keep the Markdown source path (for example `./diagram.png` or
 * `demo.mp4`) in the document, while rendering the appropriate element
 * (`img`, `video`, `audio`, or a PDF link) pointing at a browser-loadable URL.
 */
const resolvedMedia = (props: {
  resolveImageUrl?: (src: string) => string | undefined
  mediaNodeView?: NodeViewRenderer
}) =>
  Image.extend({
    renderHTML({ HTMLAttributes }) {
      const src = typeof HTMLAttributes.src === 'string' ? HTMLAttributes.src : ''
      const alt = typeof HTMLAttributes.alt === 'string' ? HTMLAttributes.alt : ''
      const title =
        typeof HTMLAttributes.title === 'string' ? HTMLAttributes.title : undefined
      const resolved = props.resolveImageUrl?.(src) ?? src
      const { kind } = markdownMediaKind({ src })
      if (kind === 'video') {
        return [
          'video',
          {
            src: resolved,
            controls: 'true',
            preload: 'metadata',
            'aria-label': alt || undefined,
            title,
            'data-markdown-src': src,
          },
        ]
      }
      if (kind === 'audio') {
        return [
          'audio',
          {
            src: resolved,
            controls: 'true',
            preload: 'metadata',
            'aria-label': alt || undefined,
            title,
            'data-markdown-src': src,
          },
        ]
      }
      if (kind === 'pdf') {
        return [
          'a',
          {
            href: resolved,
            target: '_blank',
            rel: 'noreferrer',
            title,
            'data-markdown-src': src,
          },
          alt || src,
        ]
      }
      return [
        'img',
        {
          ...HTMLAttributes,
          src: resolved,
          'data-markdown-src': src,
        },
      ]
    },
    ...(props.mediaNodeView
      ? {
          addNodeView() {
            return props.mediaNodeView!
          },
        }
      : {}),
  }).configure({ inline: false, allowBase64: false })

/** The schema every Markdown editor uses: only what Markdown (GFM) can store. */
export function markdownExtensions(props: {
  placeholder?: string
  resolveImageUrl?: (src: string) => string | undefined
  mediaNodeView?: NodeViewRenderer
  /** Draws fenced blocks; languages without a renderer stay code. */
  codeBlockNodeView?: NodeViewRenderer
  /** The `/` menu's commands, read each time it opens. */
  slashCommands?: () => SlashCommand[]
}): { extensions: Extensions } {
  return {
    extensions: [
      StarterKit.configure({
        // Underline has no Markdown syntax, so it would be lost on save.
        underline: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
        codeBlock: false,
      }),
      props.codeBlockNodeView
        ? CodeBlock.extend({ addNodeView: () => props.codeBlockNodeView! })
        : CodeBlock,
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      resolvedMedia({
        resolveImageUrl: props.resolveImageUrl,
        mediaNodeView: props.mediaNodeView,
      }),
      Placeholder.configure({ placeholder: props.placeholder ?? 'Write…' }),
      Markdown.configure({ markedOptions: { gfm: true } }),
      ...(props.slashCommands
        ? [slashCommandsExtension({ commands: props.slashCommands })]
        : []),
    ],
  }
}
