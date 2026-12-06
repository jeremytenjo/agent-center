import type { Nodes } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'

type Edit = { start: number; end: number; value: string }

/**
 * Prepares Markdown for a destination that renders Markdown but cannot see
 * this repository: thread segments become one post, images with a local path
 * are removed (hosted images stay), and task lists can become ☐/☑ bullets
 * where the destination lacks them. Code blocks are left untouched.
 */
export function rewriteMarkdownForDestination(props: {
  text: string[]
  platform: string
  taskListSymbols: boolean
}): { text: string[]; warnings: string[] } {
  const source = props.text.join('\n\n')
  const tree = fromMarkdown(source, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  })
  const edits: Edit[] = []
  let removedImages = 0
  const visit = (node: Nodes): void => {
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (node.type === 'image' && start !== undefined && end !== undefined) {
      if (!/^https?:\/\//i.test(node.url)) {
        removedImages += 1
        edits.push({ start, end, value: '' })
      }
      return
    }
    if (
      props.taskListSymbols &&
      node.type === 'listItem' &&
      typeof node.checked === 'boolean' &&
      start !== undefined
    ) {
      const contentStart = node.children[0]?.position?.start.offset ?? end ?? start
      const marker = /\[[ xX]\][ \t]?/.exec(source.slice(start, contentStart))
      if (marker)
        edits.push({
          start: start + marker.index,
          end: start + marker.index + marker[0].length,
          value: node.checked ? '☑ ' : '☐ ',
        })
    }
    if ('children' in node) node.children.forEach((child) => visit(child as Nodes))
  }
  visit(tree)
  const text = edits
    .sort((left, right) => right.start - left.start)
    .reduce(
      (current, edit) =>
        current.slice(0, edit.start) + edit.value + current.slice(edit.end),
      source,
    )
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const warnings: string[] = []
  if (props.text.length > 1)
    warnings.push(
      `${props.platform} publishes a single post, so the thread segments were joined.`,
    )
  if (removedImages)
    warnings.push(
      `${props.platform} cannot show images stored in this repository, so inline images were removed. Link to hosted images instead.`,
    )
  return { text: [text], warnings }
}
