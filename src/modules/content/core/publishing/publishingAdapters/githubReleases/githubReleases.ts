import { z } from 'zod'
import { readGit } from '../../../../../../core/activity/gitActivity/readGitRepository/readGitRepository'
import { PublishingFailure, type PublishingAdapter } from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'

const api = 'https://api.github.com/repos/'
const uploads = 'https://uploads.github.com/repos/'
const repository = /^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i
const tag = /^(?!\.)(?!.*(?:\.\.|\/\/|\.lock(?:\/|$)))[\w][\w./-]{0,127}$/u
const sha = /^[a-f\d]{40}$/
const headers = {
  'X-GitHub-Api-Version': '2022-11-28',
  Accept: 'application/vnd.github+json',
}
const releaseSchema = z.object({
  id: z.number().int().positive(),
  draft: z.boolean(),
  tag_name: z.string(),
  published_at: z.iso.datetime().nullable(),
  html_url: z.url(),
})
const assetSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  state: z.string(),
})
const contentTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  pdf: 'application/pdf',
  zip: 'application/zip',
}
const capabilities = [
  'markdown',
  'articles',
  'drafts',
  'images',
  'video',
  'multiple-media',
  'immediate',
  'verification',
  'update',
  'delete',
  'url',
  'identity',
  'rate-limits',
] as const

export function githubReleasesAdapter(props: { fetch?: typeof fetch } = {}): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)
  return {
    adapter: {
      contractVersion: 1,
      version: 2,
      id: 'github-releases',
      label: 'GitHub Releases',
      capabilities: [...capabilities],
      manualUrl: 'https://github.com/',
      accountTarget: 'GitHub repository (owner/repo)',
      options: [
        { id: 'tag', label: 'Release tag', type: 'text' },
        { id: 'revision', label: 'Verified merged commit SHA', type: 'text' },
        { id: 'draft', label: 'Create as a draft', type: 'boolean' },
        { id: 'prerelease', label: 'Mark as prerelease', type: 'boolean' },
        {
          id: 'allowTagCreation',
          label: 'Allow GitHub to create the selected tag at this SHA',
          type: 'boolean',
        },
      ],
      async validate(props) {
        const errors: string[] = []
        if (!props.account)
          return {
            errors,
            warnings: [
              'Use the project’s release and verification process before recording a public release.',
            ],
          }
        const { tag: requestedTag, revision, allowTagCreation } = props.payload.options
        if (
          typeof requestedTag !== 'string' ||
          !tag.test(requestedTag) ||
          !(await readGit({
            root: props.project.repositoryRoot,
            args: ['check-ref-format', 'refs/tags/' + requestedTag],
          }).catch(() => undefined))
        )
          errors.push('Enter a valid Git release tag.')
        if (typeof revision !== 'string' || !sha.test(revision))
          errors.push('Enter a full verified, merged commit SHA.')
        if (typeof revision === 'string' && sha.test(revision)) {
          const milestone = props.source.milestones.find(
            (item) => item.kind === 'merged' && item.revision === revision,
          )
          if (
            !props.source.release?.mergedRevisions.includes(revision) ||
            !milestone ||
            !props.source.milestones.some(
              (item) =>
                item.kind === 'merge-approved' &&
                String(item.source).startsWith(String(milestone.source) + '#approval:'),
            )
          )
            errors.push(
              'Use a revision with an approved merge and corresponding repository Git evidence.',
            )
        }
        if (allowTagCreation !== true)
          errors.push(
            'Explicitly authorize GitHub to create the selected tag at this commit if the tag is missing.',
          )
        const { stdout } = await readGit({
          root: props.project.repositoryRoot,
          args: ['config', '--local', '--get-regexp', '^remote\\..*\\.url$'],
        }).catch(() => ({ stdout: '' }))
        const matches = stdout.split('\n').some((line) => {
          const match =
            /^remote\.\S+\.url (?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^\s]+)\s*$/i.exec(
              line,
            )
          return (
            match?.[1].replace(/\.git$/i, '').toLowerCase() === props.account?.externalId
          )
        })
        if (!matches)
          errors.push(
            'The connected GitHub repository must match a configured GitHub remote for this project.',
          )
        if (props.payload.media.length > 32)
          errors.push('Attach at most 32 release assets.')
        return {
          errors,
          warnings: [
            'A GitHub release does not establish a production deployment.',
            ...(props.payload.media.length
              ? [
                  'Selected media uploads as release assets. The release stays a draft until every asset uploads.',
                ]
              : []),
          ],
        }
      },
      async connect(props) {
        if (
          !props.target ||
          !repository.test(props.target) ||
          props.target.endsWith('/.') ||
          props.target.endsWith('/..')
        )
          throw new PublishingFailure(
            'rejected',
            'Enter a GitHub repository in owner/repo form.',
          )
        const { response } = await transport.request({
          url: api + props.target,
          token: props.token,
          headers,
        })
        const { data } = await transport.parse({
          response,
          schema: z.object({
            full_name: z.string().regex(repository),
            permissions: z.object({ push: z.boolean() }).optional(),
          }),
        })
        if (!data.permissions?.push)
          throw new PublishingFailure(
            'auth',
            'GitHub did not report push permission for that repository.',
          )
        return {
          identity: {
            externalId: data.full_name.toLowerCase(),
            displayName: data.full_name,
            permissions: ['repository:push'],
            capabilities: [...capabilities],
          },
        }
      },
      async publish(props) {
        const target = props.account.externalId
        const revision = String(props.payload.options.revision)
        const name = String(props.payload.options.tag)
        if (
          !repository.test(target) ||
          !tag.test(name) ||
          !sha.test(revision) ||
          props.payload.options.allowTagCreation !== true
        )
          throw new PublishingFailure(
            'rejected',
            'The approved release target is invalid.',
          )
        const { response: existing } = await transport.request({
          url: api + target + '/commits/' + encodeURIComponent('tags/' + name),
          token: props.token,
          headers,
          allowMissing: true,
        })
        if (existing.ok) {
          const { data } = await transport.parse({
            response: existing,
            schema: z.object({ sha: z.string().regex(sha) }),
          })
          if (data.sha !== revision)
            throw new PublishingFailure(
              'rejected',
              'The existing GitHub tag points at a different commit.',
            )
        }
        const draft = props.payload.options.draft === true
        const withAssets = props.media.length > 0
        // With assets the release is created as a draft so nothing becomes
        // public (and no tag is created) until every upload succeeded.
        const { response } = await transport.request({
          url: api + target + '/releases',
          token: props.token,
          mutation: !withAssets,
          headers,
          body: {
            tag_name: name,
            target_commitish: revision,
            name: props.payload.title,
            body: props.payload.text[0],
            draft: draft || withAssets,
            prerelease: props.payload.options.prerelease === true,
            generate_release_notes: false,
          },
        })
        let { data } = await transport.parse({
          response,
          schema: releaseSchema,
          mutation: !withAssets,
        })
        const expectRelease = (props: {
          release: z.infer<typeof releaseSchema>
          draft: boolean
        }) => {
          if (
            props.release.tag_name !== name ||
            props.release.draft !== props.draft ||
            !props.release.html_url
              .toLowerCase()
              .startsWith('https://github.com/' + target + '/releases/')
          )
            throw new PublishingFailure(
              'uncertain',
              'GitHub returned an unexpected release reference.',
            )
        }
        expectRelease({ release: data, draft: draft || withAssets })
        if (withAssets) {
          const releaseId = data.id
          try {
            await props.media.reduce(async (prior, item) => {
              await prior
              const extension = item.info.name.split('.').at(-1)?.toLowerCase() ?? ''
              const { response } = await transport.request({
                url:
                  uploads +
                  target +
                  '/releases/' +
                  releaseId +
                  '/assets?name=' +
                  encodeURIComponent(item.info.name) +
                  (item.info.alt
                    ? '&label=' + encodeURIComponent(item.info.alt.slice(0, 200))
                    : ''),
                token: props.token,
                headers,
                raw: {
                  bytes: item.bytes,
                  contentType: contentTypes[extension] ?? 'application/octet-stream',
                },
              })
              const { data: uploaded } = await transport.parse({
                response,
                schema: assetSchema,
              })
              if (uploaded.state !== 'uploaded')
                throw new PublishingFailure(
                  'retryable',
                  'GitHub did not finish storing a release asset.',
                )
            }, Promise.resolve())
          } catch (error) {
            // The draft is private; remove it so a retry starts clean.
            const cleaned = await transport
              .request({
                url: api + target + '/releases/' + releaseId,
                token: props.token,
                headers,
                method: 'DELETE',
                allowMissing: true,
              })
              .then(async ({ response }) => {
                await response.body?.cancel().catch(() => undefined)
                return true
              })
              .catch(() => false)
            if (!cleaned)
              throw new PublishingFailure(
                'rejected',
                'A release asset failed to upload and the private draft release ' +
                  data.html_url +
                  ' could not be removed. Delete it on GitHub before trying again.',
              )
            throw error
          }
          if (!draft) {
            const { response } = await transport.request({
              url: api + target + '/releases/' + releaseId,
              token: props.token,
              mutation: true,
              headers,
              method: 'PATCH',
              body: { draft: false },
            })
            data = (
              await transport.parse({ response, schema: releaseSchema, mutation: true })
            ).data
            expectRelease({ release: data, draft: false })
          }
        }
        return {
          receipt: {
            id: String(data.id),
            url: data.html_url,
            at: data.published_at ?? new Date().toISOString(),
            draft: data.draft,
            verification: 'provider-confirmed',
          },
        }
      },
      async verify(props) {
        if (!/^\d+$/.test(props.receipt.id ?? '')) return { verified: false }
        const { response } = await transport.request({
          url: api + props.account.externalId + '/releases/' + props.receipt.id,
          token: props.token,
          headers,
          allowMissing: true,
        })
        if (!response.ok) return { verified: false }
        const { data } = await transport.parse({ response, schema: releaseSchema })
        return {
          verified:
            String(data.id) === props.receipt.id &&
            data.tag_name === props.payload.options.tag &&
            data.draft === Boolean(props.receipt.draft),
        }
      },
      async update(props) {
        const target = props.account.externalId
        if (!/^\d+$/.test(props.receipt.id ?? '') || !repository.test(target))
          throw new PublishingFailure(
            'rejected',
            'This publication has no GitHub release identifier to update.',
          )
        if (
          props.payload.options.tag !== props.previous.options.tag ||
          props.payload.options.revision !== props.previous.options.revision
        )
          throw new PublishingFailure(
            'rejected',
            'Editing a release keeps its tag and commit. Publish a new release for a different tag or commit.',
          )
        if (props.payload.options.draft === true && !props.receipt.draft)
          throw new PublishingFailure(
            'rejected',
            'A published GitHub release cannot be turned back into a draft here.',
          )
        const draft = props.payload.options.draft === true
        const { response } = await transport.request({
          url: api + target + '/releases/' + props.receipt.id,
          token: props.token,
          mutation: true,
          headers,
          method: 'PATCH',
          body: {
            name: props.payload.title,
            body: props.payload.text[0],
            draft,
            prerelease: props.payload.options.prerelease === true,
          },
        })
        const { data } = await transport.parse({
          response,
          schema: releaseSchema,
          mutation: true,
        })
        if (String(data.id) !== props.receipt.id || data.draft !== draft)
          throw new PublishingFailure(
            'uncertain',
            'GitHub returned an unexpected release after the edit.',
          )
        return {
          receipt: {
            id: String(data.id),
            url: data.html_url,
            at: data.published_at ?? props.receipt.at,
            draft: data.draft,
            verification: 'provider-confirmed',
          },
        }
      },
      async remove(props) {
        if (!/^\d+$/.test(props.receipt.id ?? ''))
          throw new PublishingFailure(
            'rejected',
            'This publication has no GitHub release identifier to delete.',
          )
        const { response } = await transport.request({
          url: api + props.account.externalId + '/releases/' + props.receipt.id,
          token: props.token,
          headers,
          method: 'DELETE',
          mutation: true,
          allowMissing: true,
        })
        await response.body?.cancel().catch(() => undefined)
        return { removed: true }
      },
    },
  }
}
