import { cn } from '../utils'

/**
 * The one set of document styles for Markdown: the rich-text editor and the
 * read-only `MarkdownView` both use it, so a document looks the same while it
 * is edited and while it is read.
 */
export const markdownDocumentClass = cn(
  'text-sm break-words text-pretty',
  '[&_a]:underline [&_blockquote]:border-l [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground',
  '[&_h1]:text-xl [&_h1]:font-semibold [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold',
  '[&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5',
  '[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0',
  '[&_li[data-checked]]:flex [&_li[data-checked]]:items-start [&_li[data-checked]]:gap-2',
  '[&_li.task-list-item]:list-none [&_ul:has(>li.task-list-item)]:pl-0',
  '[&_code]:rounded-lg [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono',
  '[&_pre]:overflow-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_img]:max-h-80 [&_img]:rounded-lg [&_img]:object-contain',
  '[&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:bg-muted [&_th]:px-2 [&_th]:py-1 [&_th]:text-left',
  '[&_hr]:my-3 [&_hr]:border-border',
  '[&>*+*]:mt-3',
)
