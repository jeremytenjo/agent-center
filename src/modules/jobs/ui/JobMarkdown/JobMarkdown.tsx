import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { cn } from '../../../../lib/utils'

/** Renders plain job Markdown without raw HTML. */
export function JobMarkdown(props: { text: string; className?: string }) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 text-pretty [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em] [&_li]:ml-4 [&_ol]:list-decimal [&_ul]:list-disc',
        props.className,
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{props.text}</ReactMarkdown>
    </div>
  )
}
