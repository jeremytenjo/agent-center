import { createHash } from 'node:crypto'
import { extname } from 'node:path'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { Document, parseDocument } from 'yaml'
import {
  contentMetadataSchema,
  mediaNameSchema,
  type ContentCategory,
  type ContentMetadata,
} from '../../../../../../schemas/content.schema'
import { contentError } from './contentFiles'

export const markdownLimit = 1024 * 1024
export const mediaWarning = 20 * 1024 * 1024
export const mediaLimit = 100 * 1024 * 1024
const mediaExtensions = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.mp4',
  '.webm',
  '.mov',
  '.pdf',
  '.mp3',
  '.wav',
])

export function mediaFormat(props: { name: string }) {
  return {
    supported:
      mediaNameSchema.safeParse(props.name).success &&
      mediaExtensions.has(extname(props.name).toLowerCase()),
  }
}

export function checkMediaBytes(props: { name: string; bytes: Buffer }) {
  const extension = extname(props.name).toLowerCase()
  const head = props.bytes.subarray(0, 32)
  const ascii = head.toString('latin1')
  const accepted: Record<string, boolean> = {
    '.png': head.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    '.jpg': head.subarray(0, 3).toString('hex') === 'ffd8ff',
    '.jpeg': head.subarray(0, 3).toString('hex') === 'ffd8ff',
    '.gif': /^GIF8[79]a/.test(ascii),
    '.webp': /^RIFF....WEBP/s.test(ascii),
    '.avif': /^....ftyp(avif|avis)/s.test(ascii),
    '.mp4': /^....ftyp/s.test(ascii),
    '.mov': /^....(ftyp|moov|mdat|wide)/s.test(ascii),
    '.webm': head.subarray(0, 4).toString('hex') === '1a45dfa3',
    '.pdf': ascii.startsWith('%PDF-'),
    '.wav': /^RIFF....WAVE/s.test(ascii),
    '.mp3':
      ascii.startsWith('ID3') || (head[0] === 255 && ((head[1] ?? 0) & 224) === 224),
  }
  if (!accepted[extension])
    contentError({ message: `Unsupported file or file signature for "${props.name}".` })
}

export function digestContent(props: { bytes: string | Buffer }) {
  return { fingerprint: createHash('sha256').update(props.bytes).digest('hex') }
}

export function readMarkdown(props: { bytes: Buffer; category: ContentCategory }) {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(props.bytes)
  const match = /^(---\r?\n)([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(source)
  if (!match || match.index !== 0)
    contentError({
      message: 'Add YAML frontmatter delimited by --- at the top of index.md.',
    })
  const yaml = parseDocument(match[2]!, { version: '1.2', uniqueKeys: true })
  if (yaml.errors.length || yaml.warnings.length)
    contentError({
      message:
        'Invalid YAML frontmatter. ' +
        (yaml.errors[0] ?? yaml.warnings[0])!.message.split('\n')[0],
    })
  const metadata = validateMetadata({
    value: yaml.toJS({ maxAliasCount: 0 }),
    category: props.category,
  }).metadata
  return {
    header: match[0],
    yaml,
    metadata,
    body: source.slice(match[0].length),
    ...digestContent({ bytes: props.bytes }),
  }
}

export function validateMetadata(props: { value: unknown; category: ContentCategory }) {
  const parsed = contentMetadataSchema.safeParse(props.value)
  if (!parsed.success)
    contentError({
      message: parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'Frontmatter'}: ${issue.message}`)
        .join(' '),
    })
  if (props.category === 'posts' && parsed.data.release)
    contentError({ message: 'Release metadata belongs in changelog entries.' })
  if (
    props.category === 'changelog' &&
    parsed.data.status === 'published' &&
    !parsed.data.release?.releaseEvidence &&
    !parsed.data.release?.deploymentEvidence
  )
    contentError({
      message: 'A published changelog requires explicit release or deployment evidence.',
    })
  return { metadata: parsed.data }
}

export function writeMarkdown(props: {
  previous?: ReturnType<typeof readMarkdown>
  metadata: ContentMetadata
  body: string
}) {
  const previous = props.previous
  const keys = new Set([
    ...Object.keys(previous?.metadata ?? {}),
    ...Object.keys(props.metadata),
  ] as (keyof ContentMetadata)[])
  const changed = [...keys].filter(
    (key) =>
      JSON.stringify(props.metadata[key]) !== JSON.stringify(previous?.metadata[key]),
  )
  const yaml = previous?.yaml ?? new Document({})
  changed.forEach((key) => {
    const value = props.metadata[key]
    if (value === undefined || (Array.isArray(value) && !value.length)) yaml.delete(key)
    else yaml.set(key, value)
  })
  const header =
    changed.length || !previous ? '---\n' + yaml.toString() + '---\n' : previous.header
  const markdown = header + props.body
  if (Buffer.byteLength(markdown) > markdownLimit)
    contentError({ message: 'index.md exceeds the 1 MiB limit.' })
  return { markdown }
}

type MediaReference = { name: string; start: number; end: number; url: string }
export function markdownMedia(props: { body: string }) {
  const tree = fromMarkdown(props.body)
  const references: MediaReference[] = []
  const issues: string[] = []
  const imageIds = new Set<string>()
  const queue = [...tree.children] as {
    type: string
    url?: string
    identifier?: string
    position?: { start: { offset?: number }; end: { offset?: number } }
    children?: typeof queue
  }[]
  // Traverse twice so image reference definitions can appear before their uses.
  for (const node of queue) {
    if (node.type === 'imageReference' && node.identifier) imageIds.add(node.identifier)
    if (node.children) queue.push(...node.children)
  }
  queue.forEach((node) => {
    if (
      node.position?.start.offset === undefined ||
      node.position.end.offset === undefined
    )
      return
    if (
      node.type === 'html' &&
      /<(?:img|video|audio|source|object|embed)\b/i.test(
        props.body.slice(node.position.start.offset, node.position.end.offset),
      )
    )
      issues.push(
        'Use Markdown image or file links for colocated media instead of raw HTML media tags.',
      )
    const image = node.type === 'image' || imageIds.has(node.identifier ?? '')
    if (!node.url) return
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(node.url)) {
      if (image || /^file:/i.test(node.url))
        issues.push('Use a relative path to a colocated media file.')
      return
    }
    let name: string
    try {
      name = decodeURIComponent(node.url.split(/[?#]/)[0]!).replace(/^\.\//, '')
    } catch {
      issues.push('Invalid percent encoding in relative media path.')
      return
    }
    if (!image && !mediaExtensions.has(extname(name).toLowerCase())) return
    if (!mediaFormat({ name }).supported) {
      issues.push(
        `Use a supported media filename relative to this entry for "${node.url}".`,
      )
      return
    }
    references.push({
      name,
      start: node.position.start.offset,
      end: node.position.end.offset,
      url: node.url,
    })
  })
  return { references, issues }
}

export function renameMarkdownMedia(props: { body: string; from: string; to: string }) {
  const { references } = markdownMedia({ body: props.body })
  let body = props.body
  references
    .filter((reference) => reference.name === props.from)
    .sort((a, b) => b.start - a.start)
    .forEach((reference) => {
      const raw = body.slice(reference.start, reference.end)
      const destination = /^[^]*?\]\s*\(\s*<?|^\[[^]*?\]:\s*<?/.exec(raw)
      const offset = destination?.[0].length ?? -1
      if (offset < 0 || !raw.slice(offset).startsWith(reference.url))
        contentError({
          message:
            'Could not safely rewrite a media reference. Update the Markdown link to a plain relative URL and retry.',
        })
      const suffix = reference.url.match(/[?#].*$/)?.[0] ?? ''
      const url =
        (reference.url.startsWith('./') ? './' : '') +
        encodeURIComponent(props.to) +
        suffix
      body =
        body.slice(0, reference.start + offset) +
        url +
        body.slice(reference.start + offset + reference.url.length)
    })
  return { body }
}
