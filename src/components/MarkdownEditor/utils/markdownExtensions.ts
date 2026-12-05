import type { Extensions } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'

/**
 * Images keep the Markdown source path (for example `./diagram.png`) in the
 * document, and only the rendered element points at a URL the browser can load.
 */
const resolvedImage = (props: {
  resolveImageUrl?: (src: string) => string | undefined
}) =>
  Image.extend({
    renderHTML({ HTMLAttributes }) {
      const src = typeof HTMLAttributes.src === 'string' ? HTMLAttributes.src : ''
      return [
        'img',
        {
          ...HTMLAttributes,
          src: props.resolveImageUrl?.(src) ?? src,
          'data-markdown-src': src,
        },
      ]
    },
  }).configure({ inline: false, allowBase64: false })

/** The schema every Markdown editor uses: only what Markdown (GFM) can store. */
export function markdownExtensions(props: {
  placeholder?: string
  resolveImageUrl?: (src: string) => string | undefined
}): { extensions: Extensions } {
  return {
    extensions: [
      StarterKit.configure({
        // Underline has no Markdown syntax, so it would be lost on save.
        underline: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      resolvedImage({ resolveImageUrl: props.resolveImageUrl }),
      Placeholder.configure({ placeholder: props.placeholder ?? 'Write…' }),
      Markdown.configure({ markedOptions: { gfm: true } }),
    ],
  }
}
