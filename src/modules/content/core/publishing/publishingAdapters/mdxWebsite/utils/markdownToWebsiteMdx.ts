import type { Image, Nodes, Parents, Root } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'

type Edit = { start: number; end: number; value: string }

/**
 * Converts an entry's Markdown into the MDX subset a Git-based MDX website
 * accepts: Markdown only, with no JSX, expressions, raw HTML or `#` headings.
 *
 * It edits the source at parser positions instead of re-serializing, so the
 * author's Markdown is kept byte for byte apart from the changes listed here:
 * `{`, `}` and `<` in text are escaped, autolinks become ordinary links,
 * indented code becomes fenced code, headings shift down a level when the body
 * uses `#`, HTML comments are dropped and `<br>` becomes `<br />`. Local images
 * are pointed at their published paths. Anything else it cannot represent is
 * reported as an error, never dropped.
 */
export function markdownToWebsiteMdx(props: {
  markdown: string
  /** Published URL for each local media name the body may reference. */
  media: Record<string, string>
  /** Hosts allowed for absolute image URLs, besides the site itself. */
  imageHosts?: string[]
}): { mdx: string; errors: string[]; warnings: string[]; images: string[] } {
  const source = props.markdown
  const errors: string[] = []
  const warnings: string[] = []
  const images: string[] = []
  const edits: Edit[] = []
  let tree: Parents
  try {
    tree = fromMarkdown(source, {
      extensions: [gfm()],
      mdastExtensions: [gfmFromMarkdown()],
    })
  } catch {
    return { mdx: '', errors: ['The Markdown could not be read.'], warnings, images }
  }

  const line = (node: Nodes) =>
    node.position ? ` (line ${node.position.start.line})` : ''
  const range = (node: Nodes) => {
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    return start === undefined || end === undefined ? undefined : { start, end }
  }

  collectMarkdownEdits({
    tree,
    warnings,
    source,
    edits,
    range,
    errors,
    line,
    props,
    images,
  })

  const mdx = edits
    .sort((left, right) => right.start - left.start || right.end - left.end)
    .reduce(
      (current, edit) =>
        current.slice(0, edit.start) + edit.value + current.slice(edit.end),
      source,
    )
    .trim()
  return { mdx: mdx + '\n', errors: [...new Set(errors)], warnings, images }
}

function collectMarkdownEdits({
  tree,
  warnings,
  source,
  edits,
  range,
  errors,
  line,
  props,
  images,
}: {
  tree: Root
  warnings: string[]
  source: string
  edits: Edit[]
  range: (node: Nodes) => { start: number; end: number } | undefined
  errors: string[]
  line: (node: Nodes) => string
  props: Parameters<typeof markdownToWebsiteMdx>[0]
  images: string[]
}) {
  let demote = false
  const findH1 = (node: Nodes): void => {
    if (node.type === 'heading' && node.depth === 1) demote = true
    if ('children' in node) node.children.forEach((child) => findH1(child as Nodes))
  }
  findH1(tree)
  if (demote)
    warnings.push(
      'The body uses "#" headings. The title is the page heading, so every heading moved down one level.',
    )

  const escapeText = (start: number, end: number) => {
    for (let index = start; index < end; index += 1) {
      const char = source[index]
      if (char !== '{' && char !== '}' && char !== '<') continue
      let slashes = 0
      for (let back = index - 1; back >= start && source[back] === '\\'; back -= 1)
        slashes += 1
      if (slashes % 2 === 0) edits.push({ start: index, end: index, value: '\\' })
    }
  }
  const inline = new Set([
    'paragraph',
    'heading',
    'tableCell',
    'emphasis',
    'strong',
    'delete',
    'link',
  ])
  const escapeLabel = (value: string) => value.replace(/[\\[\]{}<>*_`]/g, '\\$&')

  const visit = (node: Nodes, parent?: Parents): void => {
    const at = range(node)
    switch (node.type) {
      case 'text':
        if (at) escapeText(at.start, at.end)
        return
      case 'heading': {
        if (!at) break
        const raw = source.slice(at.start, at.end)
        if (!raw.startsWith('#')) {
          if (demote || node.depth === 1)
            errors.push(`Use "#" style headings instead of underlined ones${line(node)}.`)
          break
        }
        if (demote) {
          if (node.depth === 6)
            errors.push(`Headings can only go six levels deep${line(node)}.`)
          else edits.push({ start: at.start, end: at.start, value: '#' })
        }
        break
      }
      case 'html': {
        if (!at) return
        const raw = node.value.trim()
        if (/^<!--[\s\S]*-->$/.test(raw)) {
          let end = at.end
          while (end < source.length && end - at.end < 2 && source[end] === '\n') end += 1
          edits.push({ start: at.start, end, value: '' })
        } else if (/^<br\s*\/?>$/i.test(raw)) edits.push({ ...at, value: '<br />' })
        else if (parent && inline.has(parent.type)) {
          // Prose such as `Array<string>` parses as inline HTML; show it as written.
          edits.push({ ...at, value: node.value.replace(/[<{}]/g, '\\$&') })
          warnings.push(
            `Inline HTML is shown as text on the website${line(node)}: ${raw.slice(0, 60)}`,
          )
        } else
          errors.push(
            `Raw HTML is not supported on the website${line(node)}: ${raw.slice(0, 60)}`,
          )
        return
      }
      case 'link': {
        if (at && source[at.start] === '<') {
          edits.push({ ...at, value: `[${escapeLabel(node.url)}](${node.url})` })
          return
        }
        break
      }
      case 'image': {
        if (!at) return
        const alt = (node.alt ?? '').trim()
        if (!alt)
          errors.push(`Add alternative text to the image "${node.url}"${line(node)}.`)
        let src: string | undefined
        src = resolveImageSource({ node, props, src, errors, line, images })
        if (src)
          edits.push({
            ...at,
            value:
              `![${escapeLabel(alt)}](${src}` +
              (node.title ? ` "${node.title.replace(/["\\]/g, '\\$&')}"` : '') +
              ')',
          })
        return
      }
      case 'imageReference':
        errors.push(`Use an inline image instead of an image reference${line(node)}.`)
        return
      case 'code': {
        if (!at) return
        if (/^(`{3,}|~{3,})/.test(source.slice(at.start, at.end).trimStart())) return
        if (parent?.type !== 'root') {
          errors.push(
            `Use a fenced code block (\`\`\`) inside lists and quotes${line(node)}.`,
          )
          return
        }
        const fence = node.value.includes('```') ? '~~~' : '```'
        edits.push({ ...at, value: `${fence}\n${node.value}\n${fence}` })
        return
      }
      case 'inlineCode':
        return
    }
    if ('children' in node)
      node.children.forEach((child) => visit(child as Nodes, node as Parents))
  }
  visit(tree as Nodes)
}

function resolveImageSource({
  node,
  props,
  src,
  errors,
  line,
  images,
}: {
  node: Image
  props: {
    markdown: string
    /** Published URL for each local media name the body may reference. */
    media: Record<string, string>
    /** Hosts allowed for absolute image URLs, besides the site itself. */
    imageHosts?: string[]
  }
  src: string | undefined
  errors: string[]
  line: (node: Nodes) => string
  images: string[]
}) {
  if (/^[a-z][a-z\d+.-]*:/i.test(node.url) || node.url.startsWith('//')) {
    let host = ''
    try {
      const url = new URL(node.url)
      host = url.protocol === 'https:' ? url.hostname : ''
    } catch {}
    if (host && (props.imageHosts ?? []).includes(host)) src = node.url
    else
      errors.push(
        `Attach "${node.url}" to the entry so it is published with the post${line(node)}.`,
      )
  } else {
    const name = decodeURIComponent(node.url.replace(/^\.\//, ''))
    src = props.media[name]
    if (!src)
      errors.push(
        `Select the image "${name}" as an attachment so it is published with the post${line(node)}.`,
      )
    else images.push(name)
  }
  return src
}
