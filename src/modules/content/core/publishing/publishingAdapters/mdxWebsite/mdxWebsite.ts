import { z } from 'zod'
import {
  PublishingFailure,
  type PublicationReceipt,
  type PublishingAdapter,
  type PublishingMediaInput,
  type PublishingPayload,
} from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'
import { markdownToWebsiteMdx } from './utils/markdownToWebsiteMdx'
import {
  prepareWebsiteEntry,
  publishedMediaName,
  readWebsiteDocument,
  websiteManifestSchema,
  websiteOptions,
  writeWebsiteDocument,
  type WebsiteManifest,
} from './utils/websiteDocument'

const api = 'https://api.github.com/repos/'
const repository = /^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i
const sha = /^[a-f\d]{40}$/
const headers = {
  'X-GitHub-Api-Version': '2022-11-28',
  Accept: 'application/vnd.github+json',
}
const capabilities = [
  'markdown',
  'articles',
  'images',
  'multiple-media',
  'immediate',
  'verification',
  'update',
  'delete',
  'url',
  'identity',
  'rate-limits',
] as const

const fileSchema = z.object({
  type: z.literal('file'),
  sha: z.string().regex(sha),
  encoding: z.literal('base64'),
  content: z.string(),
})
const refSchema = z.object({ object: z.object({ sha: z.string().regex(sha) }) })
const shaSchema = z.object({ sha: z.string().regex(sha) })
const commitSchema = z.object({ sha: z.string().regex(sha), tree: shaSchema })
const searchIndexSchema = z
  .array(z.object({ id: z.string(), path: z.string() }).loose())
  .max(20_000)

type File = { path: string; bytes: Buffer | null }

/**
 * Publishes an entry to a Git-based MDX website on GitHub, such as
 * jeremytenjo.com. The website repository carries a `publishing.json`
 * manifest; the adapter writes `<contentRoot>/<collection>/<slug>/index.mdx`
 * plus the selected images in one commit on the manifest's branch, and the
 * website's own build validates and deploys it. Publication is confirmed by
 * GitHub; `verify` checks the deployed page. Unpublishing sets
 * `status: unpublished` and keeps the file.
 */
export function mdxWebsiteAdapter(props: { fetch?: typeof fetch } = {}): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)

  const github = async <T>(props: {
    token: string
    path: string
    schema: z.ZodType<T>
    method?: 'GET' | 'POST' | 'PATCH'
    body?: unknown
    mutation?: boolean
    allowMissing?: boolean
  }) => {
    const { response } = await transport.request({
      url: api + props.path,
      token: props.token,
      headers,
      method: props.method,
      body: props.body,
      mutation: props.mutation,
      allowMissing: props.allowMissing,
    })
    if (response.status === 404) {
      await response.body?.cancel().catch(() => undefined)
      return undefined
    }
    return (await transport.parse({ response, schema: props.schema, mutation: props.mutation }))
      .data
  }

  const contentsPath = (target: string, path: string, ref?: string) =>
    target +
    '/contents/' +
    path.split('/').map(encodeURIComponent).join('/') +
    (ref ? '?ref=' + encodeURIComponent(ref) : '')

  const readFile = async (props: {
    token: string
    target: string
    path: string
    ref?: string
  }) => {
    const file = await github({
      token: props.token,
      path: contentsPath(props.target, props.path, props.ref),
      schema: fileSchema,
      allowMissing: true,
    })
    return file
      ? { sha: file.sha, text: Buffer.from(file.content, 'base64').toString('utf8') }
      : undefined
  }

  const readManifest = async (props: { token: string; target: string }) => {
    const file = await readFile({ ...props, path: 'publishing.json' })
    if (!file)
      throw new PublishingFailure(
        'rejected',
        'The website repository has no publishing.json manifest on its default branch.',
      )
    try {
      return { manifest: websiteManifestSchema.parse(JSON.parse(file.text)) }
    } catch {
      throw new PublishingFailure(
        'rejected',
        'The website repository’s publishing.json is not a supported manifest.',
      )
    }
  }

  const readSearchIndex = async (manifest: WebsiteManifest) => {
    const { response } = await transport
      .request({ url: manifest.siteUrl + manifest.searchIndex, allowMissing: true })
      .catch(() => ({ response: undefined }))
    if (!response?.ok) {
      await response?.body?.cancel().catch(() => undefined)
      return { records: undefined }
    }
    const { data } = await transport
      .parse({ response, schema: searchIndexSchema })
      .catch(() => ({ data: undefined }))
    return { records: data }
  }

  /** One atomic commit; returns the new head, or the current head when nothing changed. */
  const commit = async (props: {
    token: string
    target: string
    branch: string
    files: File[]
    message: string
  }) => {
    const ref = await github({
      token: props.token,
      path: props.target + '/git/ref/heads/' + props.branch,
      schema: refSchema,
    })
    const head = await github({
      token: props.token,
      path: props.target + '/git/commits/' + ref!.object.sha,
      schema: commitSchema,
    })
    const tree = await props.files.reduce<
      Promise<{ path: string; mode: '100644'; type: 'blob'; sha: string | null }[]>
    >(async (prior, file) => {
      const entries = await prior
      const blob = file.bytes
        ? await github({
            token: props.token,
            path: props.target + '/git/blobs',
            schema: shaSchema,
            body: { content: file.bytes.toString('base64'), encoding: 'base64' },
          })
        : undefined
      return [
        ...entries,
        { path: file.path, mode: '100644', type: 'blob', sha: blob?.sha ?? null },
      ]
    }, Promise.resolve([]))
    const created = await github({
      token: props.token,
      path: props.target + '/git/trees',
      schema: shaSchema,
      body: { base_tree: head!.tree.sha, tree },
    })
    if (created!.sha === head!.tree.sha) return { sha: head!.sha, changed: false }
    const next = await github({
      token: props.token,
      path: props.target + '/git/commits',
      schema: shaSchema,
      body: { message: props.message, tree: created!.sha, parents: [head!.sha] },
    })
    try {
      await github({
        token: props.token,
        path: props.target + '/git/refs/heads/' + props.branch,
        schema: z.unknown(),
        method: 'PATCH',
        body: { sha: next!.sha, force: false },
        mutation: true,
      })
    } catch (error) {
      if (error instanceof PublishingFailure && error.kind === 'rejected')
        throw new PublishingFailure(
          'retryable',
          `The website’s ${props.branch} branch moved while publishing. Try again.`,
        )
      throw error
    }
    return { sha: next!.sha, changed: true }
  }

  const locate = (manifest: WebsiteManifest, url: string | undefined) => {
    if (!url?.startsWith(manifest.siteUrl + '/')) return undefined
    const path = url.slice(manifest.siteUrl.length)
    for (const [collection, value] of Object.entries(manifest.collections)) {
      const match = new RegExp('^' + value.route + '/([a-z0-9-]+)$').exec(path)
      if (match) return { collection, slug: match[1]! }
    }
    return undefined
  }
  const documentPath = (manifest: WebsiteManifest, collection: string, slug: string) =>
    `${manifest.contentRoot}/${collection}/${slug}/index.mdx`

  const write = async (props: {
    token: string
    target: string
    payload: PublishingPayload
    media: PublishingMediaInput[]
    previousUrl?: string
  }): Promise<{ receipt: PublicationReceipt }> => {
    const { payload, token, target } = props
    const { manifest } = await readManifest({ token, target })
    const prepared = prepareWebsiteEntry({ payload })
    if (prepared.errors.length)
      throw new PublishingFailure('rejected', prepared.errors.join(' '))
    const { entry } = prepared
    const collection = Object.entries(manifest.collections).find(([, value]) =>
      value.types.includes(entry.type),
    )?.[0]
    if (!collection)
      throw new PublishingFailure(
        'rejected',
        `The website has no "${entry.type}" content type. Use one of: ${Object.values(
          manifest.collections,
        )
          .flatMap((value) => value.types)
          .join(', ')}.`,
      )

    const bytes = new Map(props.media.map((item) => [item.info.name, item.bytes]))
    const mediaFiles: File[] = []
    const sources: Record<string, string> = {}
    for (const media of payload.media) {
      const extension = media.name.slice(media.name.lastIndexOf('.')).toLowerCase()
      if (!manifest.media.imageExtensions.includes(extension))
        throw new PublishingFailure(
          'rejected',
          `The website does not accept "${media.name}". Use ${manifest.media.imageExtensions.join(', ')} images.`,
        )
      if (media.size > manifest.media.maxImageBytes)
        throw new PublishingFailure(
          'rejected',
          `"${media.name}" is larger than the website’s ${(manifest.media.maxImageBytes / 1024 / 1024).toFixed(1)} MB image limit. Compress it first.`,
        )
      const name = publishedMediaName(media)
      const mediaPath = `${manifest.media.directory}/${payload.contentId}/${name}`
      const content = bytes.get(media.name)
      if (content) mediaFiles.push({ path: mediaPath, bytes: content })
      else if (
        !(await github({
          token,
          path: contentsPath(target, mediaPath, manifest.branch),
          schema: z.object({ sha: z.string() }).loose(),
          allowMissing: true,
        }))
      )
        throw new PublishingFailure(
          'rejected',
          `"${media.name}" is not on the website yet. An edit can only use images that were published before; publish new images in a new publication.`,
        )
      sources[media.name] = `${manifest.media.publicPath}/${payload.contentId}/${name}`
    }
    const converted = markdownToWebsiteMdx({ markdown: payload.text.join('\n\n'), media: sources })
    if (converted.errors.length)
      throw new PublishingFailure('rejected', converted.errors.join(' '))

    for (const [kind, ids] of [
      ['projects', entry.projects],
      ['plugins', entry.plugins],
    ] as const)
      for (const id of ids)
        if (!(await readFile({ token, target, path: `${manifest.contentRoot}/${kind}/${id}.json`, ref: manifest.branch })))
          throw new PublishingFailure(
            'rejected',
            `The website has no ${kind.slice(0, -1)} "${id}".`,
          )

    const { records } = await readSearchIndex(manifest)
    const url = `${manifest.siteUrl}${manifest.collections[collection]!.route}/${entry.slug}`
    const indexed = records?.find((record) => record.id === payload.contentId)
    const previous =
      locate(manifest, props.previousUrl) ??
      locate(manifest, indexed ? manifest.siteUrl + indexed.path : undefined)
    if (previous && previous.collection !== collection)
      throw new PublishingFailure(
        'rejected',
        'This entry is already published in another section of the website. Keep its type, or unpublish it first.',
      )

    const path = documentPath(manifest, collection, entry.slug)
    const existing = await readFile({ token, target, path, ref: manifest.branch })
    const current = existing ? readWebsiteDocument(existing.text) : undefined
    if (existing && current?.data.id !== payload.contentId)
      throw new PublishingFailure(
        'rejected',
        `The website already has a different entry at ${url}. Choose another slug.`,
      )
    const moved = previous && previous.slug !== entry.slug ? previous : undefined
    const old = moved
      ? await readFile({
          token,
          target,
          path: documentPath(manifest, moved.collection, moved.slug),
          ref: manifest.branch,
        })
      : undefined
    const oldDocument = old ? readWebsiteDocument(old.text) : undefined
    const base = current ?? oldDocument
    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
    const publishedAt =
      typeof base?.data.publishedAt === 'string' || base?.data.publishedAt instanceof Date
        ? new Date(base.data.publishedAt as string).toISOString().replace(/\.\d{3}Z$/, 'Z')
        : now
    const redirectFrom = [
      ...new Set([
        ...((base?.data.redirectFrom as string[] | undefined) ?? []),
        ...(moved ? [moved.slug] : []),
      ]),
    ].filter((slug) => slug !== entry.slug)
    const related = (payload.entry?.relatedPosts ?? []).filter(
      (id) => id !== payload.contentId && records?.some((record) => record.id === id),
    )
    const release = payload.entry?.release
    const revision = [...(release?.mergedRevisions ?? [])].reverse().find((value) => sha.test(value))
    const thumbnail = entry.thumbnail
      ? { src: sources[entry.thumbnail.name], alt: entry.thumbnail.alt }
      : undefined

    const document = writeWebsiteDocument({
      data: {
        schemaVersion: 1,
        id: payload.contentId,
        slug: entry.slug,
        title: payload.title.trim(),
        description: payload.description?.trim(),
        type: entry.type,
        category: entry.category,
        status: 'published',
        publishedAt,
        updatedAt: base ? now : undefined,
        author: manifest.author,
        projects: entry.projects,
        plugins: entry.plugins,
        tags: entry.tags,
        thumbnail,
        related,
        redirectFrom,
        release: release?.identifier
          ? {
              version: release.identifier.slice(0, 60),
              url: release.releaseEvidence?.startsWith('https://')
                ? release.releaseEvidence
                : undefined,
              revision,
            }
          : undefined,
      },
      body: converted.mdx,
    })
    // Keep the existing file when only the timestamp would change, so retries are no-ops.
    const unchanged =
      current &&
      writeWebsiteDocument({ data: { ...current.data, updatedAt: undefined }, body: current.body }) ===
        writeWebsiteDocument({
          data: { ...readWebsiteDocument(document)!.data, updatedAt: undefined },
          body: converted.mdx,
        })
    const files: File[] = [
      ...(unchanged ? [] : [{ path, bytes: Buffer.from(document, 'utf8') }]),
      ...mediaFiles,
      ...(moved && old
        ? [{ path: documentPath(manifest, moved.collection, moved.slug), bytes: null }]
        : []),
    ]
    const result = await commit({
      token,
      target,
      branch: manifest.branch,
      files,
      message: `content: ${base ? 'update' : 'publish'} "${payload.title.trim()}"\n\nAgent-Center-Content: ${payload.contentId}\nAgent-Center-Revision: ${payload.revision}`,
    })
    return {
      receipt: {
        id: result.sha,
        url,
        at: now,
        verification: 'provider-confirmed',
      },
    }
  }

  const readPage = async (url: string) => {
    const { response } = await transport.request({
      url,
      headers: { Accept: 'text/html' },
      allowMissing: true,
    })
    const reader = response.body?.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (reader) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > 4 * 1024 * 1024) break
        chunks.push(chunk.value)
      }
    } finally {
      await reader?.cancel().catch(() => undefined)
    }
    return { status: response.status, html: Buffer.concat(chunks).toString('utf8') }
  }
  const escapeHtml = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;')

  return {
    adapter: {
      contractVersion: 1,
      version: 1,
      id: 'mdx-website',
      label: 'MDX website (GitHub)',
      capabilities: [...capabilities],
      manualUrl: 'https://github.com/',
      accountTarget: 'Website GitHub repository (owner/repo)',
      accountTargetScope: 'any',
      includeEntryMetadata: true,
      options: websiteOptions.map((option) => ({ ...option })),
      async validate(props) {
        const warnings = [
          'Publishing commits to the website repository; its build validates the post and deploys it.',
        ]
        if (!props.account)
          return {
            errors: [],
            warnings: [
              ...warnings,
              'Connect the website repository to publish automatically, or record a manual publication.',
            ],
          }
        const prepared = prepareWebsiteEntry({ payload: props.payload })
        const sources = Object.fromEntries(
          props.payload.media.map((media) => [media.name, '/' + publishedMediaName(media)]),
        )
        const converted = markdownToWebsiteMdx({
          markdown: props.payload.text.join('\n\n'),
          media: sources,
        })
        const unused = props.payload.media
          .filter((media) => !converted.images.includes(media.name))
          .filter((media) => media.name !== prepared.entry.thumbnail?.name)
          .map((media) => media.name)
        return {
          errors: [...prepared.errors, ...converted.errors],
          warnings: [
            ...warnings,
            ...prepared.warnings,
            ...converted.warnings,
            ...(unused.length
              ? [`These attachments are committed but not shown in the post: ${unused.join(', ')}.`]
              : []),
            ...(props.payload.entry?.relatedPosts.length
              ? ['Related posts are linked only when they are already published on the website.']
              : []),
            'Project and plugin ids and the slug are checked against the website repository when publishing.',
            'Verify after the website finishes deploying; the page is checked live.',
          ],
        }
      },
      async connect(props) {
        const target = props.target ?? ''
        if (!repository.test(target) || target.endsWith('/.') || target.endsWith('/..'))
          throw new PublishingFailure('rejected', 'Enter the website repository as owner/repo.')
        const data = await github({
          token: props.token,
          path: target,
          schema: z.object({
            full_name: z.string().regex(repository),
            permissions: z.object({ push: z.boolean() }).optional(),
          }),
        })
        if (!data)
          throw new PublishingFailure('rejected', 'GitHub could not find that repository.')
        if (!data.permissions?.push)
          throw new PublishingFailure(
            'auth',
            'GitHub did not report push permission for that repository.',
          )
        const { manifest } = await readManifest({ token: props.token, target: data.full_name })
        return {
          identity: {
            externalId: data.full_name.toLowerCase(),
            displayName: `${data.full_name} (${new URL(manifest.siteUrl).host})`,
            permissions: ['repository:push'],
            capabilities: [...capabilities],
          },
        }
      },
      async publish(props) {
        if (props.part !== 0 || props.payload.text.length !== 1)
          throw new PublishingFailure('rejected', 'The website publishes one document.')
        return write({
          token: props.token,
          target: props.account.externalId,
          payload: props.payload,
          media: props.media,
        })
      },
      async update(props) {
        return write({
          token: props.token,
          target: props.account.externalId,
          payload: props.payload,
          media: [],
          previousUrl: props.receipt.url,
        })
      },
      async verify(props) {
        if (!props.receipt.url) return { verified: false }
        const { status, html } = await readPage(props.receipt.url)
        if (status !== 200) return { verified: false }
        const canonical = /<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]+)"/i.exec(html)?.[1]
        return {
          verified:
            canonical === props.receipt.url && html.includes(escapeHtml(props.payload.title.trim())),
        }
      },
      async remove(props) {
        const target = props.account.externalId
        const { manifest } = await readManifest({ token: props.token, target })
        const located = locate(manifest, props.receipt.url)
        if (!located)
          throw new PublishingFailure(
            'rejected',
            'This publication’s URL does not belong to the website’s sections.',
          )
        const path = documentPath(manifest, located.collection, located.slug)
        const file = await readFile({ token: props.token, target, path, ref: manifest.branch })
        const document = file ? readWebsiteDocument(file.text) : undefined
        if (!document || document.data.status === 'unpublished') return { removed: true }
        if (document.data.id !== props.payload.contentId)
          throw new PublishingFailure(
            'rejected',
            'The website entry at this URL now belongs to a different post.',
          )
        await commit({
          token: props.token,
          target,
          branch: manifest.branch,
          files: [
            {
              path,
              bytes: Buffer.from(
                writeWebsiteDocument({
                  data: { ...document.data, status: 'unpublished' },
                  body: document.body,
                }),
                'utf8',
              ),
            },
          ],
          message: `content: unpublish "${props.payload.title.trim()}"\n\nAgent-Center-Content: ${props.payload.contentId}`,
        })
        return { removed: true }
      },
    },
  }
}
