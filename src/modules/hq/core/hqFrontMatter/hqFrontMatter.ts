import { Document, parseDocument } from 'yaml'

import {
  hqPageFrontMatterSchema,
  type HqPageFrontMatter,
} from '../../../../schemas/hq.schema'

const FRONT_MATTER = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m

/**
 * Splits a page into its front matter and body. A page without front matter,
 * or with front matter HQ cannot read, keeps all its text as the body.
 */
export function parseHqPage(props: { source: string }): {
  frontMatter: HqPageFrontMatter
  body: string
} {
  const match = FRONT_MATTER.exec(props.source)
  if (!match || match.index !== 0) return { frontMatter: {}, body: props.source }
  const yaml = parseDocument(match[1]!, { version: '1.2', uniqueKeys: true })
  if (yaml.errors.length) return { frontMatter: {}, body: props.source }
  const parsed = hqPageFrontMatterSchema.safeParse(yaml.toJS({ maxAliasCount: 0 }) ?? {})
  if (!parsed.success) return { frontMatter: {}, body: props.source }
  // One blank line separates front matter from the body; it is not body text.
  const body = props.source.slice(match[0].length).replace(/^\r?\n/, '')
  return { frontMatter: parsed.data, body }
}

/** Joins front matter and body; empty values are left out. */
export function serializeHqPage(props: {
  frontMatter: HqPageFrontMatter
  body: string
}): { source: string } {
  const entries = Object.entries(props.frontMatter).filter(
    ([, value]) => value !== undefined && value !== '',
  )
  if (!entries.length) return { source: props.body }
  const yaml = new Document(Object.fromEntries(entries)).toString({ lineWidth: 0 })
  return { source: `---\n${yaml}---\n\n${props.body.replace(/^(\r?\n)+/, '')}` }
}

/** The title a page shows: front matter, else its first heading, else its id. */
export function hqPageTitle(props: {
  frontMatter: HqPageFrontMatter
  body: string
  id: string
}): { title: string } {
  if (props.frontMatter.title?.trim()) return { title: props.frontMatter.title.trim() }
  const heading = /^#\s+(.+)$/m.exec(props.body)?.[1]?.trim()
  if (heading) return { title: heading }
  const last = props.id.split('/').pop() ?? props.id
  const words = last.replace(/-/g, ' ')
  return { title: words.charAt(0).toUpperCase() + words.slice(1) }
}
