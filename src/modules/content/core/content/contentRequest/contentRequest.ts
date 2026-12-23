import { z } from 'zod'
import { readGit } from '../../../../../core/activity/gitActivity/readGitRepository/readGitRepository'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import { resolveContentProjects } from '../resolveContentProjects/resolveContentProjects'
import {
  contentIdSchema,
  type ContentDiagnostic,
} from '../../../../../schemas/content.schema'
import { contentEvidence } from '../contentEvidence/contentEvidence'
import {
  contentQuerySchema,
  loadContent,
  mutateContent,
  queryContentIndex,
  reconcileContent,
} from '../contentIndex/contentIndex'
import { contentMutationSchema } from '../contentRepository/contentMutationSchemas/contentMutationSchemas'
import { contentError } from '../contentRepository/utils/contentFiles'
import { mediaWarning } from '../contentRepository/utils/contentMarkdown'
import { postConversation, postConversations } from '../postConversation/postConversation'

const projectId = z.string().min(1).max(256).optional()
const requestSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('list'),
    projectId,
    all: z.boolean().default(false),
    filters: contentQuerySchema.partial().optional(),
  }),
  z.strictObject({
    operation: z.literal('projects'),
    projectId,
    all: z.boolean().default(false),
  }),
  z.strictObject({ operation: z.literal('load'), projectId, id: contentIdSchema }),
  z.strictObject({ operation: z.literal('evidence'), projectId, id: contentIdSchema }),
  z.strictObject({ operation: z.literal('rebuild'), projectId }),
  z.strictObject({
    operation: z.literal('mutate'),
    projectId,
    mutation: contentMutationSchema,
  }),
  z.strictObject({
    operation: z.literal('post.conversation'),
    projectId,
    id: contentIdSchema,
    create: z.boolean().default(false),
  }),
  z.strictObject({
    operation: z.literal('post.conversations'),
    projectId,
    ids: z.array(contentIdSchema).max(200),
  }),
])

async function repositoryDiagnostics(props: {
  root: string
  path: string
  status?: string
  media?: { name: string; size: number; lfsPointer: boolean }[]
}) {
  const diagnostics: ContentDiagnostic[] = []
  if (props.status !== 'published') {
    const visibility = await readGit({
      root: props.root,
      args: ['config', '--local', '--get', 'agentcenter.repositoryVisibility'],
      maxBuffer: 1024,
    }).catch(() => undefined)
    if (visibility?.stdout.trim().toLowerCase() === 'public')
      diagnostics.push({
        path: props.path,
        severity: 'warning',
        message:
          'This repository is marked public in local Git settings. Anyone with repository access can read unpublished content. Remote visibility requires separate verification.',
      })
  }
  const large = props.media?.filter((asset) => asset.size >= mediaWarning) ?? []
  if (large.length) {
    const checked = await readGit({
      root: props.root,
      args: ['check-attr', '-z', '--stdin', 'filter'],
      input: large.map((asset) => props.path + '/' + asset.name).join('\0') + '\0',
      maxBuffer: 128 * 1024,
    }).catch(() => undefined)
    const output = checked?.stdout.split('\0') ?? []
    large.forEach((asset, index) => {
      const tracked = output[index * 3 + 2] === 'lfs'
      diagnostics.push({
        path: props.path + '/' + asset.name,
        severity: 'warning',
        message: asset.lfsPointer
          ? 'This checkout contains a Git LFS pointer. Materialize the asset using the repository’s Git LFS workflow.'
          : tracked
            ? 'This large asset matches an existing Git LFS filter. Check LFS availability and storage quota before committing.'
            : 'This large asset has no detected Git LFS filter. Check hosting limits or use a smaller asset.',
      })
    })
  }
  return { diagnostics }
}

export async function contentRequest(props: {
  root: string
  request: unknown
  attachment?: Buffer
}) {
  const parsed = requestSchema.safeParse(props.request)
  if (!parsed.success)
    contentError({
      code: ERROR_CODES.invalidArguments,
      message: parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'Request'}: ${issue.message}`)
        .join(' '),
    })
  const request = parsed.data
  const all =
    (request.operation === 'list' || request.operation === 'projects') && request.all
  const { project, projects, failures, currentProjectId } = await resolveContentProjects({
    root: props.root,
    projectId: request.projectId,
    all,
  })
  const catalog = {
    currentProjectId,
    projects: projects.map(({ projectId, name }) => ({ projectId, name })),
  }
  if (request.operation === 'projects') return { ...catalog, diagnostics: failures }
  if (request.operation === 'list') {
    const indexed = []
    for (const item of all && !request.projectId ? projects : [project]) {
      try {
        const result = await reconcileContent({
          project: item,
          featureId: request.filters?.featureId,
        })
        indexed.push(item)
        result.diagnostics.forEach((diagnostic) =>
          failures.push({ projectId: item.projectId, ...diagnostic }),
        )
      } catch (error) {
        if (!all) throw error
        failures.push({
          projectId: item.projectId,
          message:
            error instanceof Error ? error.message : 'Could not index this project.',
        })
      }
    }
    return {
      ...queryContentIndex({ projects: indexed, filters: request.filters }),
      diagnostics: failures,
      ...catalog,
    }
  }
  if (
    request.operation === 'post.conversation' ||
    request.operation === 'post.conversations'
  ) {
    // Agent conversations belong to the project this window serves.
    if (project.projectId !== currentProjectId)
      contentError({
        code: ERROR_CODES.repositoryBoundary,
        message: 'Open this project in its own window to chat about its posts.',
      })
    if (request.operation === 'post.conversations')
      return postConversations({ root: props.root, project, contentIds: request.ids })
    const { entry } = await loadContent({ project, id: request.id })
    return postConversation({
      root: props.root,
      project,
      contentId: entry.metadata.id,
      title: entry.metadata.title,
      create: request.create,
    })
  }
  if (request.operation === 'evidence')
    return contentEvidence({ project, id: request.id })
  if (request.operation === 'rebuild') return reconcileContent({ project, rebuild: true })
  const result =
    request.operation === 'load'
      ? await loadContent({ project, id: request.id })
      : await mutateContent({
          project,
          request: request.mutation,
          attachment: props.attachment,
        })
  if (!('entry' in result) || !result.entry) return result
  const { diagnostics } = await repositoryDiagnostics({
    root: project.repositoryRoot,
    path: result.entry.path,
    status: result.entry.metadata.status,
    media: result.entry.media,
  })
  result.entry.diagnostics.push(...diagnostics)
  return result
}
