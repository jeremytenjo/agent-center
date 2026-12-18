import { createContext, useContext } from 'react'
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'

import type { FencedBlockRenderers } from '../../MarkdownView/MarkdownView'

export const FencedBlockContext = createContext<FencedBlockRenderers | undefined>(
  undefined,
)

/**
 * A fenced code block. A language with a renderer, such as `hq-chart`, is
 * drawn by it, with its source one click away; any other block is code.
 */
export function FencedBlockView(props: ReactNodeViewProps) {
  const renderers = useContext(FencedBlockContext)
  const language = String(props.node.attrs.language ?? '')
  const render = language ? renderers?.[language] : undefined
  if (!render)
    return (
      <NodeViewWrapper as='pre'>
        <NodeViewContent<'code'> as='code' />
      </NodeViewWrapper>
    )
  return (
    <NodeViewWrapper className='flex flex-col gap-1 rounded-lg border p-2'>
      <div contentEditable={false}>{render({ code: props.node.textContent.trim() })}</div>
      <details className='text-xs text-muted-foreground'>
        <summary contentEditable={false} className='cursor-pointer select-none'>
          Source ({language})
        </summary>
        <pre>
          <NodeViewContent<'code'> as='code' />
        </pre>
      </details>
    </NodeViewWrapper>
  )
}
