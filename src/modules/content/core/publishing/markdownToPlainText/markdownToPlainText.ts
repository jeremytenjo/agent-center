import type { Nodes, PhrasingContent, RootContent } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'

/**
 * Converts a Markdown post into the plain text social platforms display. They
 * show Markdown syntax literally, so markers are removed, links keep their URL,
 * lists use bullets, and inline images are dropped (attach them as media).
 */
export function markdownToPlainText(props: { markdown: string }): {
  text: string
  removedImages: number
} {
  const tree = fromMarkdown(props.markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  })
  const counter = { removedImages: 0 }
  const text = blocks({ nodes: tree.children, counter, indent: '' })
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text, removedImages: counter.removedImages }
}

type Counter = { removedImages: number }

function blocks(props: {
  nodes: RootContent[]
  counter: Counter
  indent: string
}): string {
  return props.nodes
    .map((node) => block({ node, counter: props.counter, indent: props.indent }))
    .filter((part) => part.trim().length > 0)
    .join('\n\n')
}

function block(props: { node: RootContent; counter: Counter; indent: string }): string {
  const node = props.node
  switch (node.type) {
    case 'heading':
    case 'paragraph':
      return props.indent + inline({ nodes: node.children, counter: props.counter })
    case 'code':
      return node.value
    case 'blockquote':
      return blocks({ nodes: node.children, counter: props.counter, indent: '' })
        .split('\n')
        .map((line) => props.indent + '> ' + line)
        .join('\n')
    case 'list':
      return node.children
        .map((item, index) => {
          const marker =
            item.checked === true
              ? '☑ '
              : item.checked === false
                ? '☐ '
                : node.ordered
                  ? `${(node.start ?? 1) + index}. `
                  : '• '
          const [first, ...rest] = item.children
          const head = first
            ? block({ node: first, counter: props.counter, indent: '' })
            : ''
          const nested = rest.map((child) =>
            block({ node: child, counter: props.counter, indent: props.indent + '  ' }),
          )
          return [props.indent + marker + head, ...nested].join('\n')
        })
        .join('\n')
    case 'table':
      return node.children
        .map(
          (row) =>
            props.indent +
            row.children
              .map((cell) => inline({ nodes: cell.children, counter: props.counter }))
              .join(' | '),
        )
        .join('\n')
    case 'thematicBreak':
      return '———'
    case 'html':
    case 'definition':
    case 'footnoteDefinition':
    case 'yaml':
      return ''
    default:
      return 'children' in node
        ? blocks({
            nodes: (node as { children: RootContent[] }).children,
            counter: props.counter,
            indent: props.indent,
          })
        : 'value' in node
          ? String((node as { value: unknown }).value)
          : ''
  }
}

function inline(props: { nodes: PhrasingContent[]; counter: Counter }): string {
  return props.nodes.map((node) => phrase({ node, counter: props.counter })).join('')
}

function phrase(props: { node: PhrasingContent | Nodes; counter: Counter }): string {
  const node = props.node
  switch (node.type) {
    case 'text':
    case 'inlineCode':
      return node.value
    case 'break':
      return '\n'
    case 'image':
    case 'imageReference':
      props.counter.removedImages += 1
      return ''
    case 'link': {
      const label = inline({ nodes: node.children, counter: props.counter }).trim()
      const url = node.url
      // Autolinks and bare URLs show once; labelled links keep both.
      return !label || label === url || label === url.replace(/^mailto:/, '')
        ? url
        : `${label} (${url})`
    }
    case 'html':
      return ''
    default:
      return 'children' in node
        ? inline({
            nodes: (node as { children: PhrasingContent[] }).children,
            counter: props.counter,
          })
        : ''
  }
}
