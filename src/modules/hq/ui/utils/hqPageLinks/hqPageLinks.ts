/**
 * Links between HQ pages are relative Markdown links to the page file, such
 * as `./q1.md` or `../roadmap.md`, so they also work on GitHub.
 */

const folderOf = (id: string): string[] => id.split('/').slice(0, -1)

/** The relative link from one page to another. */
export function hqPageHref(props: { from: string; to: string }): { href: string } {
  const from = folderOf(props.from)
  const to = props.to.split('/')
  const toFolder = folderOf(props.to)
  const shared = from.findIndex((segment, index) => toFolder[index] !== segment)
  const common = shared === -1 ? from.length : shared
  const up = from.length - common
  const rest = to.slice(common).join('/')
  return { href: `${up === 0 ? './' : '../'.repeat(up)}${rest}.md` }
}

/** The page a relative `.md` link points to, or null for any other link. */
export function hqPageIdFromHref(props: { from: string; href: string }): {
  id: string | null
} {
  const href = decodeURI(props.href.split('#')[0]!.split('?')[0]!)
  if (!href.endsWith('.md') || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('/'))
    return { id: null }
  const segments = [...folderOf(props.from)]
  const resolved = href
    .slice(0, -3)
    .split('/')
    .reduce<string[] | null>((path, segment) => {
      if (!path) return null
      if (segment === '.' || segment === '') return path
      if (segment === '..') return path.length ? path.slice(0, -1) : null
      return [...path, segment]
    }, segments)
  if (!resolved?.length) return { id: null }
  const id = resolved.join('/')
  return { id: /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*$/.test(id) ? id : null }
}

/** The project path of an image a page links to, if it stays inside HQ. */
export function hqMediaPath(props: { directory: string; pageId: string; src: string }): {
  path: string | null
} {
  if (/^[a-z][a-z0-9+.-]*:/i.test(props.src) || props.src.startsWith('/'))
    return { path: null }
  const resolved = decodeURI(props.src)
    .split('/')
    .reduce<string[] | null>((path, segment) => {
      if (!path) return null
      if (segment === '.' || segment === '') return path
      if (segment === '..') return path.length ? path.slice(0, -1) : null
      return [...path, segment]
    }, folderOf(props.pageId))
  if (!resolved?.length) return { path: null }
  return { path: `${props.directory}/${resolved.join('/')}` }
}
