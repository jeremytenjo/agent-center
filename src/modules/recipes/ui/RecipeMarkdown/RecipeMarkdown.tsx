import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { cn } from '../../../../lib/utils'

/** A recipe's own Markdown (About, examples), rendered like chat text. */
export function RecipeMarkdown(props: { text: string; className?: string }) {
  return (
    <div
      className={cn(
        'chat-markdown min-w-0 max-w-full text-pretty [overflow-wrap:anywhere]',
        props.className,
      )}
    >
      <Markdown remarkPlugins={[remarkGfm]}>{props.text}</Markdown>
    </div>
  )
}
