import type { Nodes, Root } from 'mdast'

/** A whole `http(s)` URL, as an agent writes one in inline code. */
const webUrl = /^https?:\/\/\S+$/i

function linkInlineCode(node: Nodes): void {
  // A code span already inside a link keeps that link's target.
  if (node.type === 'link' || node.type === 'linkReference' || !('children' in node))
    return
  node.children = node.children.map((child) => {
    if (child.type === 'inlineCode' && webUrl.test(child.value.trim()))
      return { type: 'link', url: child.value.trim(), children: [child] }
    linkInlineCode(child)
    return child
  }) as typeof node.children
}

/**
 * Remark plugin: inline code that holds a whole web URL (`` `https://…` ``)
 * becomes a link around that code, so it renders and opens like any link.
 */
export function remarkInlineCodeLinks() {
  return (tree: Root): void => linkInlineCode(tree)
}
