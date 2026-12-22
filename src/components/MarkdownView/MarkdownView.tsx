import type { ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { cn } from 'cn'
import { markdownDocumentClass } from '@agent-center/utils/lib/markdownDocumentClass/markdownDocumentClass'

/** Draws a fenced block of one language, such as `hq-chart`, instead of code. */
export type FencedBlockRenderers = Record<string, (props: { code: string }) => ReactNode>

/**
 * The read-only Markdown renderer: GFM, no raw HTML, and the same document
 * styles as the rich-text editor. Pages pass `components` to resolve media or
 * links, and `fencedBlocks` to draw special fenced blocks.
 */
export function MarkdownView(props: {
  markdown: string
  className?: string
  components?: Components
  fencedBlocks?: FencedBlockRenderers
}) {
  const fencedBlocks = props.fencedBlocks
  const components: Components = fencedBlocks
    ? {
        ...props.components,
        pre: ({ children, node }) => {
          const code = node?.children[0]
          const language =
            code && code.type === 'element'
              ? String(
                  (code.properties.className as string[] | undefined)?.[0] ?? '',
                ).replace(/^language-/, '')
              : ''
          const render = fencedBlocks[language]
          if (render && code && code.type === 'element') {
            const text = code.children
              .map((child) => (child.type === 'text' ? child.value : ''))
              .join('')
            return <>{render({ code: text.trim() })}</>
          }
          return <pre>{children}</pre>
        },
      }
    : (props.components ?? {})
  return (
    <div className={cn(markdownDocumentClass, props.className)}>
      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
        {props.markdown}
      </Markdown>
    </div>
  )
}
