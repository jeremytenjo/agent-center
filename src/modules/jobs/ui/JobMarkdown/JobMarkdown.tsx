import { MarkdownView } from '@agent-center/components/markdown/MarkdownView/MarkdownView'

/** Renders plain job Markdown without raw HTML. */
export function JobMarkdown(props: { text: string; className?: string }) {
  return <MarkdownView markdown={props.text} className={props.className} />
}
