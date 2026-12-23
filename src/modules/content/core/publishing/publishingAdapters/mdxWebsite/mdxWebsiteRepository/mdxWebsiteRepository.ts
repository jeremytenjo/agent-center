import { z } from 'zod'
import { publishingTransport } from '../../publishingTransport/publishingTransport'
import { PublishingFailure } from '../../publishingAdapters'
import { websiteManifestSchema, type WebsiteManifest } from '../utils/websiteDocument'

const api = 'https://api.github.com/repos/'

export const repository = /^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i

const sha = /^[a-f\d]{40}$/

const headers = {
  'X-GitHub-Api-Version': '2022-11-28',
  Accept: 'application/vnd.github+json',
}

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

export type File = { path: string; bytes: Buffer | null }

/** GitHub contents and git-data calls the MDX website adapter makes against the website repository. */
export function mdxWebsiteRepository(transport: ReturnType<typeof publishingTransport>) {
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
    return (
      await transport.parse({ response, schema: props.schema, mutation: props.mutation })
    ).data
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
  const commit = createWebsiteCommit({ github })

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
  return {
    github,
    contentsPath,
    readFile,
    readManifest,
    readSearchIndex,
    commit,
    locate,
    documentPath,
  }
}

export type MdxWebsiteRepository = ReturnType<typeof mdxWebsiteRepository>

function createWebsiteCommit({
  github,
}: {
  github: <T>(props: {
    token: string
    path: string
    schema: z.ZodType<T>
    method?: 'GET' | 'POST' | 'PATCH'
    body?: unknown
    mutation?: boolean
    allowMissing?: boolean
  }) => Promise<T | undefined>
}) {
  return async (props: {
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
}
