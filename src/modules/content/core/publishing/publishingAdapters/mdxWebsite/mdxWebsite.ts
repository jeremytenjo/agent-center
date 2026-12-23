import { z } from 'zod'
import { PublishingFailure, type PublishingAdapter } from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'
import { markdownToWebsiteMdx } from './utils/markdownToWebsiteMdx'
import {
  prepareWebsiteEntry,
  publishedMediaName,
  readWebsiteDocument,
  websiteOptions,
  writeWebsiteDocument,
} from './utils/websiteDocument'
import {
  mdxWebsiteRepository,
  repository,
} from './mdxWebsiteRepository/mdxWebsiteRepository'
import { writeMdxEntry } from './writeMdxEntry/writeMdxEntry'
import { readMdxPage, escapeHtml } from './readMdxPage/readMdxPage'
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

  const repo = mdxWebsiteRepository(transport)
  const { github, readFile, readManifest, commit, locate, documentPath } = repo
  const write = (input: Parameters<typeof writeMdxEntry>[1]) => writeMdxEntry(repo, input)
  const readPage = (url: string) => readMdxPage(transport, url)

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
          props.payload.media.map((media) => [
            media.name,
            '/' + publishedMediaName(media),
          ]),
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
              ? [
                  `These attachments are committed but not shown in the post: ${unused.join(', ')}.`,
                ]
              : []),
            ...(props.payload.entry?.relatedPosts.length
              ? [
                  'Related posts are linked only when they are already published on the website.',
                ]
              : []),
            'Project and plugin ids and the slug are checked against the website repository when publishing.',
            'Verify after the website finishes deploying; the page is checked live.',
          ],
        }
      },
      async connect(props) {
        const target = props.target ?? ''
        if (!repository.test(target) || target.endsWith('/.') || target.endsWith('/..'))
          throw new PublishingFailure(
            'rejected',
            'Enter the website repository as owner/repo.',
          )
        const data = await github({
          token: props.token,
          path: target,
          schema: z.object({
            full_name: z.string().regex(repository),
            permissions: z.object({ push: z.boolean() }).optional(),
          }),
        })
        if (!data)
          throw new PublishingFailure(
            'rejected',
            'GitHub could not find that repository.',
          )
        if (!data.permissions?.push)
          throw new PublishingFailure(
            'auth',
            'GitHub did not report push permission for that repository.',
          )
        const { manifest } = await readManifest({
          token: props.token,
          target: data.full_name,
        })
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
        const canonical = /<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]+)"/i.exec(
          html,
        )?.[1]
        return {
          verified:
            canonical === props.receipt.url &&
            html.includes(escapeHtml(props.payload.title.trim())),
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
        const file = await readFile({
          token: props.token,
          target,
          path,
          ref: manifest.branch,
        })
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
